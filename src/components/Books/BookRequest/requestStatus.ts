import type { BookEditionRequest } from '@server/books/interfaces/book';
import { MediaRequestStatus, MediaStatus } from '@server/constants/media';

export type BookFormat = BookEditionRequest['format'];

export type BookRequestStatusView =
  | { kind: 'declined' }
  | { kind: 'failed' }
  | { kind: 'status'; status: MediaStatus };

interface BookRequestLike {
  status: MediaRequestStatus;
  media: { status: MediaStatus };
  editionRequests?: Pick<
    BookEditionRequest,
    'format' | 'status' | 'editionStatus'
  >[];
}

const FORMAT_ORDER: BookFormat[] = ['audiobook', 'ebook'];

/** The distinct formats a request asks for, audiobook first. */
export const getRequestedFormats = (
  editionRequests: Pick<BookEditionRequest, 'format'>[] = []
): BookFormat[] =>
  FORMAT_ORDER.filter((format) =>
    editionRequests.some((editionRequest) => editionRequest.format === format)
  );

const isClosed = (status: MediaRequestStatus) =>
  status === MediaRequestStatus.DECLINED ||
  status === MediaRequestStatus.FAILED;

/**
 * The status shown for a book request. Declined and failed requests keep their
 * own badges. Otherwise the requested editions decide: all available is
 * Available, some available is Partially Available, and none available is
 * Processing once approved or Pending (shown as Requested) before that. A
 * delivered request whose book has left the library is Deleted.
 */
export const getBookRequestStatus = (
  request: BookRequestLike
): BookRequestStatusView => {
  if (request.status === MediaRequestStatus.DECLINED) {
    return { kind: 'declined' };
  }

  if (request.status === MediaRequestStatus.FAILED) {
    return { kind: 'failed' };
  }

  const active = (request.editionRequests ?? []).filter(
    (editionRequest) => !isClosed(editionRequest.status)
  );

  if (active.length === 0) {
    return { kind: 'status', status: request.media.status };
  }

  const available = active.filter(
    (editionRequest) => editionRequest.editionStatus === MediaStatus.AVAILABLE
  ).length;

  if (available === active.length) {
    return { kind: 'status', status: MediaStatus.AVAILABLE };
  }

  if (available > 0) {
    return { kind: 'status', status: MediaStatus.PARTIALLY_AVAILABLE };
  }

  if (
    active.every(
      (editionRequest) => editionRequest.status === MediaRequestStatus.COMPLETED
    ) &&
    active.some(
      (editionRequest) => editionRequest.editionStatus === MediaStatus.DELETED
    )
  ) {
    return { kind: 'status', status: MediaStatus.DELETED };
  }

  const processing =
    request.status === MediaRequestStatus.APPROVED ||
    request.status === MediaRequestStatus.COMPLETED ||
    active.some(
      (editionRequest) => editionRequest.status === MediaRequestStatus.APPROVED
    );

  return {
    kind: 'status',
    status: processing ? MediaStatus.PROCESSING : MediaStatus.PENDING,
  };
};
