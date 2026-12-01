import type {
  BookDetails,
  BookEdition,
  BookQuotaResponse,
  BookRequestBody,
} from '@server/books/interfaces/book';
import {
  canRequestFormat,
  type BookFormat,
  type PermissionExtUser,
} from '@server/books/lib/permissionsExt';
import { MediaRequestStatus, MediaStatus } from '@server/constants/media';

export type RequestFormat = BookFormat;

export const REQUEST_FORMATS: RequestFormat[] = ['audiobook', 'ebook'];

/** Edition ids picked per format. An empty list means the format is off. */
export type FormatSelection = Record<RequestFormat, number[]>;

type EditionSource = Pick<BookDetails, 'editions' | 'preferredEditions'>;

const TAKEN_STATUSES = new Set<MediaStatus>([
  MediaStatus.PENDING,
  MediaStatus.PROCESSING,
  MediaStatus.PARTIALLY_AVAILABLE,
  MediaStatus.AVAILABLE,
]);

/** Requested or available editions cannot be picked again. */
export const isEditionTaken = (edition: Pick<BookEdition, 'status'>): boolean =>
  edition.status !== undefined && TAKEN_STATUSES.has(edition.status);

export const getSelectableEditions = (
  book: EditionSource,
  format: RequestFormat
): BookEdition[] =>
  (book.editions[format] ?? []).filter((edition) => !isEditionTaken(edition));

/** The preferred edition when it is still free, otherwise the first free one. */
export const getDefaultEdition = (
  book: EditionSource,
  format: RequestFormat
): BookEdition | undefined => {
  const selectable = getSelectableEditions(book, format);

  return (
    selectable.find(
      (edition) => edition.id === book.preferredEditions?.[format]
    ) ?? selectable[0]
  );
};

/** Formats the book has editions for and the user may request. */
export const getRequestableFormats = (
  book: Pick<BookDetails, 'editions'>,
  user: PermissionExtUser
): RequestFormat[] =>
  REQUEST_FORMATS.filter(
    (format) =>
      (book.editions[format]?.length ?? 0) > 0 && canRequestFormat(user, format)
  );

/** True when at least one requestable format still has a free edition. */
export const hasSelectableEdition = (
  book: EditionSource,
  user: PermissionExtUser
): boolean =>
  getRequestableFormats(book, user).some(
    (format) => getSelectableEditions(book, format).length > 0
  );

/**
 * Formats with nothing requested yet start checked with their default
 * edition; formats that already have requested editions start unchecked.
 */
export const getInitialSelection = (
  book: EditionSource,
  formats: RequestFormat[]
): FormatSelection => {
  const selection: FormatSelection = { audiobook: [], ebook: [] };

  for (const format of formats) {
    const untouched = !(book.editions[format] ?? []).some(isEditionTaken);
    const defaultEdition = getDefaultEdition(book, format);

    if (untouched && defaultEdition) {
      selection[format] = [defaultEdition.id];
    }
  }

  return selection;
};

/** Checking a format selects its default edition; unchecking clears it. */
export const toggleFormat = (
  selection: FormatSelection,
  book: EditionSource,
  format: RequestFormat
): FormatSelection => {
  if (selection[format].length > 0) {
    return { ...selection, [format]: [] };
  }

  const defaultEdition = getDefaultEdition(book, format);

  return defaultEdition
    ? { ...selection, [format]: [defaultEdition.id] }
    : selection;
};

/** Multi-select: any number of editions of one format may be picked. */
export const toggleEdition = (
  selection: FormatSelection,
  format: RequestFormat,
  editionId: number
): FormatSelection => ({
  ...selection,
  [format]: selection[format].includes(editionId)
    ? selection[format].filter((id) => id !== editionId)
    : [...selection[format], editionId],
});

export const getSelectedFormats = (
  selection: FormatSelection
): RequestFormat[] =>
  REQUEST_FORMATS.filter((format) => selection[format].length > 0);

export const buildRequestBody = (
  hardcoverId: number,
  selection: FormatSelection
): BookRequestBody => ({
  hardcoverId,
  editions: REQUEST_FORMATS.flatMap((format) =>
    selection[format].map((hardcoverEditionId) => ({
      format,
      hardcoverEditionId,
    }))
  ),
});

/** Whether the user already has a pending or approved request for the book. */
export const hasActiveRequest = (
  book: Pick<BookDetails, 'mediaInfo'>,
  userId?: number
): boolean =>
  userId !== undefined &&
  (book.mediaInfo?.requests ?? []).some(
    (request) =>
      request.requestedBy?.id === userId &&
      (request.status === MediaRequestStatus.PENDING ||
        request.status === MediaRequestStatus.APPROVED)
  );

/**
 * Quota counts requests, not editions: adding editions to a request the user
 * already has is always allowed.
 */
export const isQuotaBlocking = (
  quota: Pick<BookQuotaResponse, 'restricted'> | undefined,
  book: Pick<BookDetails, 'mediaInfo'>,
  userId?: number
): boolean => !!quota?.restricted && !hasActiveRequest(book, userId);
