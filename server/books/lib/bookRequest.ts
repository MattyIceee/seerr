import ScriptoriumAPI, {
  ScriptoriumError,
  type ScriptoriumBook,
} from '@server/books/api/scriptorium';
import type {
  BookEditionRequest,
  BookMediaRequest,
  BookQuotaResponse,
  BookRequestBody,
} from '@server/books/interfaces/book';
import {
  autoApprovesFormat,
  canRequestFormat,
  type BookFormat,
} from '@server/books/lib/permissionsExt';
import { refreshBookStatusForRequest } from '@server/books/lib/status';
import { booksEnabled } from '@server/books/lib/switch';
import {
  MediaRequestStatus,
  MediaStatus,
  MediaType,
} from '@server/constants/media';
import dataSource from '@server/datasource';
import Media from '@server/entity/Media';
import {
  MediaRequest,
  QuotaRestrictedError,
  RequestPermissionError,
} from '@server/entity/MediaRequest';
import type { User } from '@server/entity/User';
import Edition from '@server/entity/books/Edition';
import EditionRequest from '@server/entity/books/EditionRequest';
import { Permission } from '@server/lib/permissions';
import { getSettings } from '@server/lib/settings';
import { AfterDate } from '@server/utils/dateHelpers';
import requestLock, {
  mediaKey,
  mediaLock,
  userKey,
} from '@server/utils/requestLock';
import { In, Not, type EntityManager } from 'typeorm';

export class BooksDisabledError extends Error {}
export class BookRequestValidationError extends Error {}
export class BookNotFoundError extends Error {}

export type BookRequestClient = Pick<ScriptoriumAPI, 'getBook'>;

interface ResolvedEdition {
  format: BookFormat;
  hardcoverEditionId: number | null;
  asin?: string | null;
}

const createClient = (): BookRequestClient =>
  new ScriptoriumAPI(getSettings().books.scriptorium);

const isBookFormat = (format: unknown): format is BookFormat =>
  format === 'audiobook' || format === 'ebook';

const validateBody = (body: BookRequestBody): void => {
  if (!body || !Number.isInteger(body.hardcoverId) || body.hardcoverId <= 0) {
    throw new BookRequestValidationError('A valid hardcoverId is required.');
  }

  if (!Array.isArray(body.editions) || body.editions.length === 0) {
    throw new BookRequestValidationError('At least one edition is required.');
  }

  for (const edition of body.editions) {
    if (!edition || !isBookFormat(edition.format)) {
      throw new BookRequestValidationError(
        'Edition format must be audiobook or ebook.'
      );
    }

    if (edition.asin !== undefined) {
      if (typeof edition.asin !== 'string' || !edition.asin.trim()) {
        throw new BookRequestValidationError('asin must be a non-empty string.');
      }
      if (edition.format !== 'audiobook') {
        throw new BookRequestValidationError(
          'asin is only supported for audiobook requests.'
        );
      }
    }

    if (
      edition.hardcoverEditionId !== undefined &&
      (!Number.isInteger(edition.hardcoverEditionId) ||
        edition.hardcoverEditionId <= 0)
    ) {
      throw new BookRequestValidationError(
        'Edition IDs must be positive integers.'
      );
    }

    // hardcoverEditionId may be omitted to use the preferred edition.
    // Audiobook requests may also be ASIN-only.
  }
};

const resolveEdition = (
  book: ScriptoriumBook,
  format: BookFormat,
  hardcoverEditionId?: number,
  asin?: string
): ResolvedEdition => {
  const normalizedAsin =
    typeof asin === 'string' && asin.trim() ? asin.trim() : undefined;

  if (format === 'audiobook' && normalizedAsin && hardcoverEditionId == null) {
    return { format, hardcoverEditionId: null, asin: normalizedAsin };
  }

  const editionId =
    hardcoverEditionId ?? book.preferredEditions?.[format] ?? null;

  if (editionId == null) {
    if (format === 'audiobook' && normalizedAsin) {
      return { format, hardcoverEditionId: null, asin: normalizedAsin };
    }
    throw new BookRequestValidationError(
      `There is no ${format} edition available for this book.`
    );
  }

  if (!Number.isInteger(editionId) || editionId <= 0) {
    throw new BookRequestValidationError(
      'Edition IDs must be positive integers.'
    );
  }

  const edition = (book.editions?.[format] ?? []).find(
    (candidate) => candidate.id === editionId && candidate.bookId === book.id
  );

  if (!edition) {
    throw new BookRequestValidationError(
      hardcoverEditionId == null
        ? `No ${format} edition available for this book.`
        : `Edition ${editionId} does not belong to this book or is not an ${format} edition.`
    );
  }

  return {
    format,
    hardcoverEditionId: edition.id,
    asin: normalizedAsin ?? edition.asin ?? undefined,
  };
};

const mapEditionRequests = (
  editionRequests: EditionRequest[]
): BookEditionRequest[] =>
  editionRequests.map((editionRequest) => {
    const mapped: Partial<EditionRequest> = { ...editionRequest };
    delete mapped.request;
    return mapped as BookEditionRequest;
  });

const mapRequest = (
  request: MediaRequest,
  editionRequests: EditionRequest[]
): BookMediaRequest =>
  Object.assign(request, {
    type: MediaType.BOOK,
    editionRequests: mapEditionRequests(editionRequests),
  }) as BookMediaRequest;

const ensureEditions = async (
  entityManager: EntityManager,
  media: Media,
  editions: ResolvedEdition[]
): Promise<void> => {
  const localEditions = editions.filter(
    (edition): edition is ResolvedEdition & { hardcoverEditionId: number } =>
      typeof edition.hardcoverEditionId === 'number'
  );

  if (localEditions.length === 0) {
    return;
  }

  const existingEditions = await entityManager.find(Edition, {
    where: { media: { id: media.id } },
  });
  const existingIds = new Set(
    existingEditions.map((edition) => edition.hardcoverEditionId)
  );
  const missingEditions = localEditions
    .filter((edition) => !existingIds.has(edition.hardcoverEditionId))
    .map(
      (edition) =>
        new Edition({
          media: Promise.resolve(media),
          hardcoverEditionId: edition.hardcoverEditionId,
          format: edition.format,
          status: MediaStatus.UNKNOWN,
        })
    );

  if (missingEditions.length > 0) {
    await entityManager.save(missingEditions);
  }
};

export const getBookQuota = async (
  user: User,
  entityManager?: EntityManager
): Promise<BookQuotaResponse> => {
  const manager = entityManager ?? dataSource.manager;
  const canBypass = user.hasPermission(Permission.MANAGE_USERS);
  const limit = canBypass
    ? 0
    : (user.bookQuotaLimit ?? getSettings().books.defaultQuota.quotaLimit);
  const days = user.bookQuotaDays ?? getSettings().books.defaultQuota.quotaDays;
  const quotaStart = new Date();

  if (days) {
    quotaStart.setDate(quotaStart.getDate() - days);
  }

  const used = limit
    ? await manager.count(MediaRequest, {
        where: {
          requestedBy: { id: user.id },
          type: MediaType.BOOK,
          status: Not(MediaRequestStatus.DECLINED),
          ignoreQuota: false,
          ...(days ? { createdAt: AfterDate(quotaStart) } : {}),
        },
      })
    : 0;

  return {
    limit,
    days,
    used,
    remaining: limit ? Math.max(0, limit - used) : undefined,
    restricted: !!(limit && limit - used <= 0),
  };
};

// Loaded lazily: the subscriber imports this module, so a static import would be circular.
const dispatchEditions = async (
  request: MediaRequest,
  manager: EntityManager
): Promise<void> => {
  const { dispatchApprovedBookEditions } =
    await import('@server/books/subscriber/BookRequestSubscriber');
  await dispatchApprovedBookEditions(request, manager);
};

export const requestBook = async (
  body: BookRequestBody,
  user: User,
  clientFactory: () => BookRequestClient = createClient
): Promise<BookMediaRequest> =>
  requestLock.dispatch(userKey(user.id), () =>
    mediaLock.dispatch(mediaKey(MediaType.BOOK, body?.hardcoverId ?? 0), () =>
      dataSource.transaction(async (entityManager) => {
        if (!booksEnabled()) {
          throw new BooksDisabledError('Books are disabled');
        }

        validateBody(body);

        const formats = [
          ...new Set(body.editions.map((edition) => edition.format)),
        ];

        for (const format of formats) {
          if (!canRequestFormat(user, format)) {
            throw new RequestPermissionError(
              `You do not have permission to make ${format} requests.`
            );
          }
        }

        let book: ScriptoriumBook | null;

        try {
          book = await clientFactory().getBook(body.hardcoverId);
        } catch (error) {
          if (error instanceof ScriptoriumError && error.status === 404) {
            throw new BookNotFoundError('Book not found.');
          }

          throw error;
        }

        if (!book) {
          throw new BookNotFoundError('Book not found.');
        }

        const resolvedEditions = [
          ...new Map(
            body.editions.map((edition) => {
              const resolved = resolveEdition(
                book,
                edition.format,
                edition.hardcoverEditionId,
                edition.asin
              );

              return [
                `${resolved.format}:${resolved.hardcoverEditionId ?? resolved.asin ?? ''}`,
                resolved,
              ] as const;
            })
          ).values(),
        ];
        const requestedFormats = [
          ...new Set(resolvedEditions.map((edition) => edition.format)),
        ];
        const autoApprove = requestedFormats.every((format) =>
          autoApprovesFormat(user, format)
        );
        const existingRequest = await entityManager.findOne(MediaRequest, {
          where: {
            type: MediaType.BOOK,
            status: In([
              MediaRequestStatus.PENDING,
              MediaRequestStatus.APPROVED,
            ]),
            requestedBy: { id: user.id },
            media: {
              hardcoverId: body.hardcoverId,
              mediaType: MediaType.BOOK,
            },
          },
          relations: { media: true, requestedBy: true, modifiedBy: true },
          order: { id: 'ASC' },
        });

        if (existingRequest) {
          const existingEditionRequests = await entityManager.find(
            EditionRequest,
            {
              where: { request: { id: existingRequest.id } },
              order: { id: 'ASC' },
            }
          );
          const existingEditionIds = new Set(
            existingEditionRequests.map(
              (editionRequest) =>
                `${editionRequest.format}:${editionRequest.hardcoverEditionId ?? editionRequest.asin ?? ''}`
            )
          );
          const newEditions = resolvedEditions.filter(
            (edition) =>
              !existingEditionIds.has(
                `${edition.format}:${edition.hardcoverEditionId ?? edition.asin ?? ''}`
              )
          );

          if (newEditions.length === 0) {
            return mapRequest(existingRequest, existingEditionRequests);
          }

          await ensureEditions(
            entityManager,
            existingRequest.media,
            resolvedEditions
          );

          const newEditionStatus =
            existingRequest.status === MediaRequestStatus.APPROVED &&
            newEditions.every((edition) =>
              autoApprovesFormat(user, edition.format)
            )
              ? MediaRequestStatus.APPROVED
              : MediaRequestStatus.PENDING;
          const newEditionRequests = newEditions.map(
            (edition) =>
              new EditionRequest({
                request: existingRequest,
                format: edition.format,
                hardcoverEditionId: edition.hardcoverEditionId,
                asin: edition.asin ?? null,
                status: newEditionStatus,
              })
          );

          await entityManager.save(newEditionRequests);

          if (newEditionStatus === MediaRequestStatus.APPROVED) {
            await dispatchEditions(existingRequest, entityManager);
          }

          await refreshBookStatusForRequest(existingRequest.id, entityManager);

          return mapRequest(existingRequest, [
            ...existingEditionRequests,
            ...newEditionRequests,
          ]);
        }

        const quota = await getBookQuota(user, entityManager);

        if (quota.restricted) {
          throw new QuotaRestrictedError('Book Quota exceeded.');
        }

        const mediaRepository = entityManager.getRepository(Media);
        let media = await mediaRepository.findOne({
          where: {
            hardcoverId: body.hardcoverId,
            mediaType: MediaType.BOOK,
          },
        });

        if (!media) {
          media = new Media({
            hardcoverId: body.hardcoverId,
            mediaType: MediaType.BOOK,
            status: MediaStatus.PENDING,
          });
          await mediaRepository.save(media);
        } else if (
          media.status === MediaStatus.UNKNOWN ||
          media.status === MediaStatus.DELETED
        ) {
          media.status = MediaStatus.PENDING;
          await mediaRepository.save(media);
        }

        await ensureEditions(entityManager, media, resolvedEditions);

        const request = new MediaRequest({
          type: MediaType.BOOK,
          media,
          requestedBy: user,
          modifiedBy: autoApprove ? user : undefined,
          status: autoApprove
            ? MediaRequestStatus.APPROVED
            : MediaRequestStatus.PENDING,
          is4k: false,
          isAutoRequest: false,
          ignoreQuota: false,
        });

        await entityManager.save(request);

        const editionRequests = resolvedEditions.map(
          (edition) =>
            new EditionRequest({
              request,
              format: edition.format,
              hardcoverEditionId: edition.hardcoverEditionId,
              asin: edition.asin ?? null,
              status: autoApprove
                ? MediaRequestStatus.APPROVED
                : MediaRequestStatus.PENDING,
            })
        );

        await entityManager.save(editionRequests);

        if (request.status === MediaRequestStatus.APPROVED) {
          await dispatchEditions(request, entityManager);
        }

        await refreshBookStatusForRequest(request.id, entityManager);

        return mapRequest(request, editionRequests);
      })
    )
  );

/**
 * Atomically applies a book request status to every edition request.
 * The generic request status and retry endpoints call this helper.
 */
export const updateBookRequestStatus = async (
  request: MediaRequest,
  entityManager?: EntityManager
): Promise<BookMediaRequest> => {
  const synchronizeStatus = async (
    manager: EntityManager
  ): Promise<BookMediaRequest> => {
    await manager.update(
      EditionRequest,
      { request: { id: request.id } },
      { status: request.status }
    );
    await manager.save(request);
    await refreshBookStatusForRequest(request.id, manager);

    const editionRequests = await manager.find(EditionRequest, {
      where: { request: { id: request.id } },
      order: { id: 'ASC' },
    });

    return mapRequest(request, editionRequests);
  };

  return entityManager
    ? synchronizeStatus(entityManager)
    : dataSource.transaction(synchronizeStatus);
};
