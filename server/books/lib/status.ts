import type { BookFormat } from '@server/books/lib/permissionsExt';
import {
  MediaRequestStatus,
  MediaStatus,
  MediaType,
} from '@server/constants/media';
import dataSource from '@server/datasource';
import Media from '@server/entity/Media';
import { MediaRequest } from '@server/entity/MediaRequest';
import Edition from '@server/entity/books/Edition';
import EditionRequest from '@server/entity/books/EditionRequest';
import type { EntityManager } from 'typeorm';

export interface RollupEdition {
  format: BookFormat;
  hardcoverEditionId: number | null;
  status: MediaStatus;
}

const isAvailable = (status: MediaStatus): boolean =>
  status === MediaStatus.AVAILABLE;

/**
 * Computes a book's status from its editions. Completeness is relative to what
 * was requested: an ebook-only book with only an ebook requested is AVAILABLE.
 *
 * `requestStatuses` are the statuses of the non-declined edition requests; they
 * only decide between PROCESSING and PENDING when nothing is available yet.
 * When omitted, a requested book that is not available is PENDING.
 */
export function rollupBookStatus(
  editions: RollupEdition[],
  requestedFormats: BookFormat[],
  requestStatuses?: MediaRequestStatus[]
): MediaStatus {
  const availableFormats = new Set(
    editions
      .filter((edition) => isAvailable(edition.status))
      .map((e) => e.format)
  );
  const requested = [...new Set(requestedFormats)];

  if (requested.length === 0) {
    return availableFormats.size > 0
      ? MediaStatus.AVAILABLE
      : MediaStatus.UNKNOWN;
  }

  const availableRequested = requested.filter((format) =>
    availableFormats.has(format)
  );

  if (availableRequested.length === requested.length) {
    return MediaStatus.AVAILABLE;
  }

  if (availableRequested.length > 0) {
    return MediaStatus.PARTIALLY_AVAILABLE;
  }

  if (
    editions.some((edition) => edition.status === MediaStatus.PROCESSING) ||
    requestStatuses?.includes(MediaRequestStatus.APPROVED)
  ) {
    return MediaStatus.PROCESSING;
  }

  if (
    !requestStatuses ||
    requestStatuses.includes(MediaRequestStatus.PENDING)
  ) {
    return MediaStatus.PENDING;
  }

  return MediaStatus.UNKNOWN;
}

/** Loads a book's editions and requests, computes its status and saves it if changed. */
export async function refreshBookStatus(
  mediaId: number,
  entityManager: EntityManager = dataSource.manager
): Promise<void> {
  const media = await entityManager.findOne(Media, { where: { id: mediaId } });

  if (
    !media ||
    media.mediaType !== MediaType.BOOK ||
    media.status === MediaStatus.BLOCKLISTED
  ) {
    return;
  }

  const editions = await entityManager.find(Edition, {
    where: { media: { id: mediaId } },
  });
  const editionRequests = await entityManager.find(EditionRequest, {
    where: { request: { media: { id: mediaId }, type: MediaType.BOOK } },
  });
  const active = editionRequests.filter(
    (editionRequest) => editionRequest.status !== MediaRequestStatus.DECLINED
  );
  const status = rollupBookStatus(
    editions.map((edition) => ({
      format: edition.format,
      hardcoverEditionId: edition.hardcoverEditionId ?? null,
      status: edition.status,
    })),
    active.map((editionRequest) => editionRequest.format),
    active.map((editionRequest) => editionRequest.status)
  );

  if (status !== media.status) {
    media.status = status;
    await entityManager.save(media);
  }
}

/** Refreshes the status of the book a request belongs to. */
export async function refreshBookStatusForRequest(
  requestId: number,
  entityManager: EntityManager = dataSource.manager
): Promise<void> {
  const request = await entityManager.findOne(MediaRequest, {
    where: { id: requestId },
    relations: { media: true },
  });

  if (request?.media) {
    await refreshBookStatus(request.media.id, entityManager);
  }
}
