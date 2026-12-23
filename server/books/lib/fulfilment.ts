import type { BookFormat } from '@server/books/lib/permissionsExt';
import { MediaRequestStatus, MediaStatus } from '@server/constants/media';

export interface FulfilmentEdition {
  format: BookFormat;
  hardcoverEditionId?: number | null;
  status: MediaStatus;
  updatedAt: Date;
}

export interface FulfilmentRequest {
  format: BookFormat;
  hardcoverEditionId?: number | null;
  status: MediaRequestStatus;
  createdAt: Date;
}

/**
 * The available edition that fulfils an edition request.
 *
 * The requested edition itself always counts. Otherwise the library may have
 * recognized the delivered file as another edition, or only as the book (an
 * audiobook requested by ASIN has no Hardcover edition). Such an edition counts
 * when no other request names it and it turned up after this request was made,
 * so a narration that was already there never fulfils a request for another.
 */
export const findFulfillingEdition = <T extends FulfilmentEdition>(
  request: FulfilmentRequest,
  editions: T[],
  activeRequests: FulfilmentRequest[]
): T | undefined => {
  const available = editions.filter(
    (edition) =>
      edition.format === request.format &&
      edition.status === MediaStatus.AVAILABLE
  );
  const exact =
    request.hardcoverEditionId != null
      ? available.find(
          (edition) => edition.hardcoverEditionId === request.hardcoverEditionId
        )
      : undefined;

  if (exact) {
    return exact;
  }

  const requestedIds = new Set(
    activeRequests.map((active) => active.hardcoverEditionId)
  );

  return available.find(
    (edition) =>
      (edition.hardcoverEditionId == null ||
        !requestedIds.has(edition.hardcoverEditionId)) &&
      edition.updatedAt >= request.createdAt
  );
};

/**
 * Availability to show for one edition request. A completed request may have
 * been delivered as another edition of its format; an open one only ever shows
 * the edition it names.
 */
export const getRequestedEditionStatus = (
  request: Pick<FulfilmentRequest, 'format' | 'hardcoverEditionId' | 'status'>,
  editions: Pick<
    FulfilmentEdition,
    'format' | 'hardcoverEditionId' | 'status'
  >[]
): MediaStatus | undefined => {
  const sameFormat = editions.filter(
    (edition) => edition.format === request.format
  );

  if (request.status === MediaRequestStatus.COMPLETED) {
    for (const status of [MediaStatus.AVAILABLE, MediaStatus.DELETED]) {
      if (sameFormat.some((edition) => edition.status === status)) {
        return status;
      }
    }
  }

  return request.hardcoverEditionId != null
    ? sameFormat.find(
        (edition) => edition.hardcoverEditionId === request.hardcoverEditionId
      )?.status
    : undefined;
};
