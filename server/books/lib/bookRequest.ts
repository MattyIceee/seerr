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
import dataSource, { getRepository } from '@server/datasource';
import Media from '@server/entity/Media';
import {
  MediaRequest,
  QuotaRestrictedError,
  RequestPermissionError,
} from '@server/entity/MediaRequest';
import type { User } from '@server/entity/User';
import Edition from '@server/entity/books/Edition';
import EditionRequest from '@server/entity/books/EditionRequest';
import { Notification } from '@server/lib/notifications';
import { Permission } from '@server/lib/permissions';
import { getSettings } from '@server/lib/settings';
import logger from '@server/logger';
import { AfterDate } from '@server/utils/dateHelpers';
import requestLock, {
  mediaKey,
  mediaLock,
  requestKey,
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
        throw new BookRequestValidationError(
          'asin must be a non-empty string.'
        );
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

  // Only audiobooks carry an ASIN: a Kindle edition's ASIN must not reach nabus.
  return {
    format,
    hardcoverEditionId: edition.id,
    asin:
      format === 'audiobook'
        ? (normalizedAsin ?? edition.asin ?? undefined)
        : undefined,
  };
};

const fetchBook = async (
  clientFactory: () => BookRequestClient,
  hardcoverId: number
): Promise<ScriptoriumBook> => {
  let book: ScriptoriumBook | null;

  try {
    book = await clientFactory().getBook(hardcoverId);
  } catch (error) {
    if (error instanceof ScriptoriumError && error.status === 404) {
      throw new BookNotFoundError('Book not found.');
    }

    throw error;
  }

  if (!book) {
    throw new BookNotFoundError('Book not found.');
  }

  return book;
};

const editionKey = (edition: {
  format: BookFormat;
  hardcoverEditionId?: number | null;
  asin?: string | null;
}): string =>
  `${edition.format}:${edition.hardcoverEditionId ?? edition.asin ?? ''}`;

/** Resolves every requested edition against the book and drops exact duplicates. */
const resolveEditions = (
  book: ScriptoriumBook,
  body: BookRequestBody
): ResolvedEdition[] => [
  ...new Map(
    body.editions.map((edition) => {
      const resolved = resolveEdition(
        book,
        edition.format,
        edition.hardcoverEditionId,
        edition.asin
      );

      return [editionKey(resolved), resolved] as const;
    })
  ).values(),
];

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

/** The request as stored: dispatching or refreshing may have moved it on. */
const reloadRequest = async (
  request: MediaRequest,
  entityManager: EntityManager
): Promise<BookMediaRequest> => {
  const stored = await entityManager.findOneOrFail(MediaRequest, {
    where: { id: request.id },
  });
  const editionRequests = await entityManager.find(EditionRequest, {
    where: { request: { id: request.id } },
    order: { id: 'ASC' },
  });

  request.status = stored.status;
  return mapRequest(request, editionRequests);
};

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
          // Fork: manga and comic requests share the book quota, one series request counting as one (D12).
          type: In([MediaType.BOOK, MediaType.MANGA, MediaType.COMIC]),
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

/**
 * The new-request notification of a book request. Sent after the transaction has
 * committed: the notification reads the media and edition rows on another
 * connection, which on Postgres cannot see them any earlier.
 */
const notifyBookRequestCreated = async (
  request: MediaRequest,
  autoApproved: boolean
): Promise<void> => {
  try {
    const media = await getRepository(Media).findOneOrFail({
      where: { id: request.media.id },
    });

    MediaRequest.sendNotification(
      request,
      media,
      !autoApproved
        ? Notification.MEDIA_PENDING
        : media.status === MediaStatus.AVAILABLE
          ? Notification.MEDIA_AVAILABLE
          : Notification.MEDIA_AUTO_APPROVED
    );
  } catch (e) {
    // The request itself is saved; a failed notification must not fail it.
    logger.error('Failed to send the notification for a new book request', {
      label: 'Book Request',
      requestId: request.id,
      errorMessage: e.message,
    });
  }
};

export const requestBook = async (
  body: BookRequestBody,
  user: User,
  clientFactory: () => BookRequestClient = createClient
): Promise<BookMediaRequest> => {
  const created: { request: MediaRequest; autoApproved: boolean }[] = [];

  const result = await requestLock.dispatch(userKey(user.id), () =>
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

        const book = await fetchBook(clientFactory, body.hardcoverId);
        const resolvedEditions = resolveEditions(book, body);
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

          return reloadRequest(existingRequest, entityManager);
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
          // The column defaults to now, but nothing is in the library yet.
          media.mediaAddedAt = null as unknown as Date;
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
        created.push({ request, autoApproved: autoApprove });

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

        return reloadRequest(request, entityManager);
      })
    )
  );

  for (const { request, autoApproved } of created) {
    await notifyBookRequestCreated(request, autoApproved);
  }

  return result;
};

/**
 * Atomically applies a book request status to every edition request that is
 * not already complete.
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
      {
        request: { id: request.id },
        status: Not(MediaRequestStatus.COMPLETED),
      },
      { status: request.status }
    );
    await manager.save(request);
    await refreshBookStatusForRequest(request.id, manager);

    return reloadRequest(request, manager);
  };

  return entityManager
    ? synchronizeStatus(entityManager)
    : dataSource.transaction(synchronizeStatus);
};

export class BookRequestNotFoundError extends Error {}
export class BookRequestStateError extends Error {}

const TAKEN_EDITION_STATUSES = [
  MediaStatus.AVAILABLE,
  MediaStatus.PARTIALLY_AVAILABLE,
];

/**
 * Replaces the editions of a pending book request with a new selection, like
 * upstream's edit of a pending movie or series request. The requester may edit
 * their own request; users with MANAGE_REQUESTS may edit any. The edit keeps
 * the request itself, so it neither adds to nor frees the requester's quota.
 */
export const editBookRequest = async (
  requestId: number,
  body: BookRequestBody,
  user: User,
  clientFactory: () => BookRequestClient = createClient
): Promise<BookMediaRequest> =>
  requestLock.dispatch(requestKey(requestId), async () => {
    const found = await dataSource.getRepository(MediaRequest).findOne({
      where: { id: requestId, type: MediaType.BOOK },
      relations: { media: true, requestedBy: true },
    });

    if (!found) {
      throw new BookRequestNotFoundError('Request not found.');
    }

    const ownerId = found.requestedBy.id;

    return requestLock.dispatch(userKey(ownerId), () =>
      mediaLock.dispatch(
        mediaKey(MediaType.BOOK, found.media.hardcoverId ?? 0),
        () =>
          dataSource.transaction(async (entityManager) => {
            if (!booksEnabled()) {
              throw new BooksDisabledError('Books are disabled');
            }

            const request = await entityManager.findOne(MediaRequest, {
              where: { id: requestId, type: MediaType.BOOK },
              relations: { media: true, requestedBy: true, modifiedBy: true },
            });

            if (!request) {
              throw new BookRequestNotFoundError('Request not found.');
            }

            if (
              request.requestedBy.id !== user.id &&
              !user.hasPermission(Permission.MANAGE_REQUESTS)
            ) {
              throw new RequestPermissionError(
                'You do not have permission to modify this request.'
              );
            }

            if (request.status !== MediaRequestStatus.PENDING) {
              throw new BookRequestStateError(
                'Only pending requests can be modified.'
              );
            }

            validateBody(body);

            if (body.hardcoverId !== request.media.hardcoverId) {
              throw new BookRequestValidationError(
                'hardcoverId does not match this request.'
              );
            }

            const formats = [
              ...new Set(body.editions.map((edition) => edition.format)),
            ];

            for (const format of formats) {
              if (!canRequestFormat(request.requestedBy, format)) {
                throw new RequestPermissionError(
                  `You do not have permission to make ${format} requests.`
                );
              }
            }

            const book = await fetchBook(clientFactory, body.hardcoverId);
            const resolvedEditions = resolveEditions(book, body);
            const taken = new Set<string>();
            const otherEditionRequests = await entityManager.find(
              EditionRequest,
              {
                where: {
                  request: {
                    id: Not(request.id),
                    type: MediaType.BOOK,
                    media: { id: request.media.id },
                    status: Not(MediaRequestStatus.DECLINED),
                  },
                },
              }
            );

            for (const editionRequest of otherEditionRequests) {
              taken.add(editionKey(editionRequest));
            }

            for (const edition of await entityManager.find(Edition, {
              where: {
                media: { id: request.media.id },
                status: In(TAKEN_EDITION_STATUSES),
              },
            })) {
              taken.add(editionKey(edition));
            }

            const duplicate = resolvedEditions.find((edition) =>
              taken.has(editionKey(edition))
            );

            if (duplicate) {
              throw new BookRequestValidationError(
                'One of the selected editions is already requested or available.'
              );
            }

            await ensureEditions(
              entityManager,
              request.media,
              resolvedEditions
            );
            await entityManager.delete(EditionRequest, {
              request: { id: request.id },
            });

            const editionRequests = resolvedEditions.map(
              (edition) =>
                new EditionRequest({
                  request,
                  format: edition.format,
                  hardcoverEditionId: edition.hardcoverEditionId,
                  asin: edition.asin ?? null,
                  status: MediaRequestStatus.PENDING,
                })
            );

            await entityManager.save(editionRequests);
            await refreshBookStatusForRequest(request.id, entityManager);

            return reloadRequest(request, entityManager);
          })
      )
    );
  });
