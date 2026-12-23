import type {
  BookAudioChoice,
  BookDetails,
  BookEdition,
  BookEditionRequest,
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

/** Picked option ids per format. Audiobooks may use Audible ASINs. */
export type FormatSelection = Record<RequestFormat, string[]>;

/** A book's editions, with its Audible choices once they are loaded. */
export type EditionSource = Pick<
  BookDetails,
  'editions' | 'preferredEditions'
> & {
  audioChoices?: BookAudioChoice[];
};

const TAKEN_STATUSES = new Set<MediaStatus>([
  MediaStatus.PENDING,
  MediaStatus.PROCESSING,
  MediaStatus.PARTIALLY_AVAILABLE,
  MediaStatus.AVAILABLE,
]);

export type BookAudioOption = BookEdition | BookAudioChoice;

/**
 * Audible choices carry an ASIN but no Hardcover edition `id`. Hardcover editions also have an `asin` field (often
 * null), so the presence of `asin` alone does not identify a choice.
 */
export const isAudioChoice = (
  option: BookAudioOption
): option is BookAudioChoice =>
  !('id' in option) && typeof (option as BookAudioChoice).asin === 'string';

export const getOptionId = (option: BookAudioOption): string =>
  isAudioChoice(option) ? option.asin : String(option.id);

/** Requested or available options cannot be picked again. */
export const isEditionTaken = (option: Pick<BookEdition, 'status'>): boolean =>
  option.status !== undefined && TAKEN_STATUSES.has(option.status);

/**
 * The audiobooks to show for a book: Audible's when it has any, Hardcover's otherwise. Hardcover often lists the
 * same recording again without an ASIN, so mixing both shows duplicates. A Hardcover edition that is already
 * requested or available stays listed even when no Audible choice matches it.
 */
export const getAudioOptions = (book: EditionSource): BookAudioOption[] => {
  const editions = book.editions.audiobook ?? [];
  const choices = book.audioChoices ?? [];

  if (choices.length === 0) {
    return editions;
  }

  return [
    ...choices,
    ...editions.filter(
      (edition) =>
        isEditionTaken(edition) &&
        !choices.some(
          (choice) =>
            choice.hardcoverEditionId === edition.id ||
            choice.asin === edition.asin
        )
    ),
  ];
};

export const getSelectableEditions = (
  book: EditionSource,
  format: RequestFormat
): BookAudioOption[] => {
  const options =
    format === 'audiobook'
      ? getAudioOptions(book)
      : (book.editions.ebook ?? []);
  return options.filter((option) => !isEditionTaken(option));
};

/** The preferred option when it is still free, otherwise the first free one. */
export const getDefaultEdition = (
  book: EditionSource,
  format: RequestFormat
): BookAudioOption | undefined => {
  const selectable = getSelectableEditions(book, format);

  if (format === 'audiobook' && book.audioChoices?.length) {
    return selectable[0];
  }

  return (
    selectable.find(
      (option) =>
        !isAudioChoice(option) && option.id === book.preferredEditions?.[format]
    ) ?? selectable[0]
  );
};

/** Formats the book has options for and the user may request. */
export const getRequestableFormats = (
  book: EditionSource,
  user: PermissionExtUser
): RequestFormat[] =>
  REQUEST_FORMATS.filter((format) => {
    const count =
      format === 'audiobook'
        ? getAudioOptions(book).length
        : (book.editions.ebook?.length ?? 0);
    return count > 0 && canRequestFormat(user, format);
  });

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
    const options =
      format === 'audiobook'
        ? getAudioOptions(book)
        : (book.editions.ebook ?? []);
    const untouched = !options.some(isEditionTaken);
    const defaultEdition = getDefaultEdition(book, format);

    if (
      defaultEdition &&
      (untouched || (format === 'audiobook' && !!book.audioChoices?.length))
    ) {
      selection[format] = [getOptionId(defaultEdition)];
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
    ? { ...selection, [format]: [getOptionId(defaultEdition)] }
    : selection;
};

/** Multi-select: any number of editions of one format may be picked. */
export const toggleEdition = (
  selection: FormatSelection,
  format: RequestFormat,
  optionId: string
): FormatSelection => ({
  ...selection,
  [format]: selection[format].includes(optionId)
    ? selection[format].filter((id) => id !== optionId)
    : [...selection[format], optionId],
});

export const getSelectedFormats = (
  selection: FormatSelection
): RequestFormat[] =>
  REQUEST_FORMATS.filter((format) => selection[format].length > 0);

export const buildRequestBody = (
  hardcoverId: number,
  selection: FormatSelection,
  book?: EditionSource
): BookRequestBody => {
  const audiobookOptions = book ? getAudioOptions(book) : [];
  const audiobookById = new Map(
    audiobookOptions.map((option) => [getOptionId(option), option])
  );

  return {
    hardcoverId,
    editions: REQUEST_FORMATS.flatMap((format) =>
      selection[format].map((optionId) => {
        if (format === 'audiobook') {
          const option = audiobookById.get(optionId);
          if (option && isAudioChoice(option)) {
            return {
              format,
              asin: option.asin,
              ...(option.hardcoverEditionId
                ? { hardcoverEditionId: option.hardcoverEditionId }
                : {}),
            };
          }
        }

        return {
          format,
          hardcoverEditionId: Number(optionId),
        };
      })
    ).filter(
      // Never send an edition id the API would reject (NaN, 0): drop it instead.
      (edition) =>
        'asin' in edition ||
        (Number.isInteger(edition.hardcoverEditionId) &&
          (edition.hardcoverEditionId ?? 0) > 0)
    ),
  };
};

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

type SelectionEditionRequest = Pick<
  BookEditionRequest,
  'format' | 'hardcoverEditionId' | 'asin'
>;

/**
 * Maps a request's edition requests back to modal option ids: the ASIN for
 * Audible choices (and ASIN-only audiobooks), the Hardcover edition id otherwise.
 */
export const getSelectionFromEditionRequests = (
  editionRequests: SelectionEditionRequest[],
  book?: Pick<EditionSource, 'audioChoices'>
): FormatSelection => {
  const choiceAsins = new Set(
    (book?.audioChoices ?? []).map((choice) => choice.asin)
  );
  const selection: FormatSelection = { audiobook: [], ebook: [] };

  for (const editionRequest of editionRequests) {
    const { format, hardcoverEditionId, asin } = editionRequest;
    const optionId =
      format === 'audiobook' &&
      asin &&
      (hardcoverEditionId == null || choiceAsins.has(asin))
        ? asin
        : hardcoverEditionId != null
          ? String(hardcoverEditionId)
          : undefined;

    if (optionId !== undefined && !selection[format].includes(optionId)) {
      selection[format].push(optionId);
    }
  }

  return selection;
};

/**
 * When editing, the request's own editions count as taken because the request
 * holds them. Returns a copy of the book with those options freed so they can
 * be kept or unticked like any other.
 */
export const releaseOwnEditions = <T extends EditionSource>(
  book: T,
  selection: FormatSelection
): T => {
  const own = new Set([...selection.audiobook, ...selection.ebook]);
  const release = <O extends BookAudioOption>(option: O): O =>
    own.has(getOptionId(option)) && option.status !== undefined
      ? { ...option, status: undefined }
      : option;

  return {
    ...book,
    editions: {
      ...book.editions,
      audiobook: book.editions.audiobook.map(release),
      ebook: book.editions.ebook.map(release),
    },
    ...(book.audioChoices
      ? { audioChoices: book.audioChoices.map(release) }
      : {}),
  };
};
