import { findFulfillingEdition } from '@server/books/lib/fulfilment';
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
import downloadTracker from '@server/lib/downloadtracker';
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
    requestStatuses?.includes(MediaRequestStatus.APPROVED) ||
    // Delivered, but not seen by a library scan yet.
    requestStatuses?.includes(MediaRequestStatus.COMPLETED)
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

/** nabus lists every edition it monitors but has not imported yet. */
const isInNabusQueue = (editionRequest: EditionRequest): boolean =>
  downloadTracker.getBookProgress({
    externalIds:
      editionRequest.hardcoverEditionId != null
        ? [editionRequest.hardcoverEditionId]
        : [],
    asins: [editionRequest.asin],
  }).length > 0;

/**
 * Completes every edition request the library now fulfils, and each book
 * request once all of its editions are complete. Pending requests complete too,
 * like upstream's: there is nothing left to approve.
 */
const completeFulfilledRequests = async (
  editions: Edition[],
  active: EditionRequest[],
  entityManager: EntityManager
): Promise<void> => {
  for (const editionRequest of active) {
    if (editionRequest.status === MediaRequestStatus.COMPLETED) {
      continue;
    }

    const edition = findFulfillingEdition(editionRequest, editions, active);
    const isRequestedEdition =
      edition?.hardcoverEditionId != null &&
      edition.hardcoverEditionId === editionRequest.hardcoverEditionId;

    // Something else arrived while the requested edition is still on its way.
    if (!edition || (!isRequestedEdition && isInNabusQueue(editionRequest))) {
      continue;
    }

    editionRequest.status = MediaRequestStatus.COMPLETED;
    await entityManager.update(EditionRequest, editionRequest.id, {
      status: MediaRequestStatus.COMPLETED,
    });
  }

  for (const requestId of new Set(active.map(({ request }) => request.id))) {
    const isComplete = active
      .filter(({ request }) => request.id === requestId)
      .every(({ status }) => status === MediaRequestStatus.COMPLETED);
    const request = isComplete
      ? await entityManager.findOne(MediaRequest, {
          where: { id: requestId },
          relations: { media: true, requestedBy: true, modifiedBy: true },
        })
      : null;

    if (request && request.status !== MediaRequestStatus.COMPLETED) {
      request.status = MediaRequestStatus.COMPLETED;
      await entityManager.save(request);
    }
  }
};

/**
 * Moves the date a book was added to the library forward to `addedAt`, so its
 * newest format decides its place in Recently Added.
 */
export async function recordBookAdded(
  media: Media,
  addedAt?: Date
): Promise<void> {
  const added =
    addedAt && addedAt.getTime() > 0
      ? addedAt
      : media.mediaAddedAt
        ? undefined
        : new Date();

  if (added && (!media.mediaAddedAt || added > media.mediaAddedAt)) {
    media.mediaAddedAt = added;
    await dataSource.manager.update(Media, media.id, { mediaAddedAt: added });
  }
}

/**
 * Loads a book's editions and requests, completes the requests the library
 * fulfils, then computes the book's status and saves it if changed.
 */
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
    relations: { request: true },
    order: { id: 'ASC' },
  });
  const active = editionRequests.filter(
    (editionRequest) => editionRequest.status !== MediaRequestStatus.DECLINED
  );

  // Before the book's own status: upstream approves pending requests when a
  // pending item becomes available, which would send them to nabus.
  await completeFulfilledRequests(editions, active, entityManager);

  const availableFormats = new Set(
    editions
      .filter((edition) => isAvailable(edition.status))
      .map((edition) => edition.format)
  );
  // A delivered format that has since left the library is no longer awaited.
  const awaited = active.filter(
    (editionRequest) =>
      editionRequest.status !== MediaRequestStatus.COMPLETED ||
      availableFormats.has(editionRequest.format)
  );
  const isGone =
    active.length > 0 &&
    awaited.length === 0 &&
    availableFormats.size === 0 &&
    editions.some((edition) => edition.status === MediaStatus.DELETED);
  const requested =
    awaited.length > 0 || availableFormats.size > 0 ? awaited : active;
  const status = isGone
    ? MediaStatus.DELETED
    : rollupBookStatus(
        editions.map((edition) => ({
          format: edition.format,
          hardcoverEditionId: edition.hardcoverEditionId ?? null,
          status: edition.status,
        })),
        requested.map((editionRequest) => editionRequest.format),
        requested.map((editionRequest) => editionRequest.status)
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
