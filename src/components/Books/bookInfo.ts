import type {
  BookAudioChoice,
  BookDetails,
  BookEdition,
} from '@server/books/interfaces/book';
import { MediaStatus } from '@server/constants/media';
import {
  getAudioOptions,
  isAudioChoice,
  isEditionTaken,
  type BookAudioOption,
  type EditionSource,
} from './BookRequestModal/requestSelection';

export type BookEditionFormat = BookEdition['format'];

export const EDITION_FORMAT_ORDER: BookEditionFormat[] = [
  'audiobook',
  'ebook',
  'physical',
  'unknown',
];

export interface EditionGroup {
  format: BookEditionFormat;
  editions: BookAudioOption[];
}

/**
 * Groups editions by format in a stable display order, skipping empty groups.
 * Within a group the preferred edition comes first.
 */
export const groupEditions = (book: EditionSource): EditionGroup[] =>
  EDITION_FORMAT_ORDER.flatMap((format) => {
    const editions: BookAudioOption[] =
      format === 'audiobook'
        ? getAudioOptions(book)
        : (book.editions[format] ?? []);

    if (editions.length === 0) {
      return [];
    }

    const preferredId =
      format === 'audiobook' || format === 'ebook'
        ? book.preferredEditions?.[format]
        : undefined;

    return [
      {
        format,
        editions: [...editions].sort(
          (first, second) =>
            Number(!isAudioChoice(second) && second.id === preferredId) -
            Number(!isAudioChoice(first) && first.id === preferredId)
        ),
      },
    ];
  });

/** Formats left out of the book page. Empty this to list physical editions again. */
const BOOK_PAGE_HIDDEN_FORMATS: BookEditionFormat[] = ['physical'];

/** Editions listed per format before "Show more". */
export const EDITION_PREVIEW_LIMIT = 3;

export interface EditionPreview extends EditionGroup {
  /** The editions to list right away. */
  preview: BookAudioOption[];
  /** The rest, listed on demand. */
  more: BookAudioOption[];
}

/**
 * The edition groups of the book page, each cut down to a few editions.
 * Requested and available editions are always in the preview. The remaining
 * places go to the preferred edition, then to the most popular ones: Audible
 * choices by number of ratings, Hardcover editions by readers and only in the
 * preferred edition's language.
 */
export const getEditionPreviews = (
  book: EditionSource,
  limit = EDITION_PREVIEW_LIMIT
): EditionPreview[] =>
  groupEditions(book)
    .filter(({ format }) => !BOOK_PAGE_HIDDEN_FORMATS.includes(format))
    .map(({ format, editions }) => {
      const preferredId =
        format === 'audiobook' || format === 'ebook'
          ? book.preferredEditions?.[format]
          : undefined;
      const isPreferred = (option: BookAudioOption) =>
        !isAudioChoice(option) && option.id === preferredId;
      const language = editions.find(isPreferred)?.language;
      const popularity = (option: BookAudioOption) =>
        isAudioChoice(option) ? (option.ratingsCount ?? 0) : option.usersCount;

      // Audible choices stay ahead: their ratings do not compare with readers.
      const ranked = [...editions].sort(
        (first, second) =>
          Number(isAudioChoice(second)) - Number(isAudioChoice(first)) ||
          Number(isPreferred(second)) - Number(isPreferred(first)) ||
          popularity(second) - popularity(first)
      );
      const taken = ranked.filter(isEditionTaken);
      const picked = new Set([
        ...taken,
        ...ranked
          .filter(
            (option) =>
              !isEditionTaken(option) &&
              (isAudioChoice(option) ||
                !language ||
                option.language === language)
          )
          .slice(0, Math.max(0, limit - taken.length)),
      ]);

      return {
        format,
        editions,
        preview: ranked.filter((option) => picked.has(option)),
        more: ranked.filter((option) => !picked.has(option)),
      };
    });

/**
 * The Audible choice whose rating stands for the book: the one most listeners
 * rated, among those that carry the book's own title.
 */
export const getTopRatedChoice = (
  choices?: BookAudioChoice[]
): BookAudioChoice | undefined =>
  (choices ?? [])
    .filter((choice) => choice.titleMatch && formatRating(choice.rating))
    .reduce<
      BookAudioChoice | undefined
    >((best, choice) => (!best || (choice.ratingsCount ?? 0) > (best.ratingsCount ?? 0) ? choice : best), undefined);

export const isPreferredEdition = (
  book: Pick<BookDetails, 'preferredEditions'>,
  edition: Pick<BookEdition, 'id' | 'format'>
): boolean =>
  (edition.format === 'audiobook' || edition.format === 'ebook') &&
  book.preferredEditions?.[edition.format] === edition.id;

const STATUS_RANK: Partial<Record<MediaStatus, number>> = {
  [MediaStatus.PENDING]: 1,
  [MediaStatus.PROCESSING]: 2,
  [MediaStatus.PARTIALLY_AVAILABLE]: 3,
  [MediaStatus.AVAILABLE]: 4,
};

/**
 * The most advanced edition status in a format group, or undefined when no
 * edition has been requested.
 */
export const getFormatStatus = (
  editions: Pick<BookEdition, 'status'>[]
): MediaStatus | undefined => {
  let best: MediaStatus | undefined;

  for (const { status } of editions) {
    const rank = status !== undefined ? (STATUS_RANK[status] ?? 0) : 0;

    if (rank > 0 && (best === undefined || rank > (STATUS_RANK[best] ?? 0))) {
      best = status;
    }
  }

  return best;
};

/** Series positions are shown as given: 1, 2, 3.5. */
export const formatSeriesPosition = (position: number): string =>
  String(position);

export const getRuntimeParts = (
  seconds?: number | null
): { hours: number; minutes: number } | undefined => {
  if (!seconds || seconds <= 0) {
    return undefined;
  }

  const totalMinutes = Math.round(seconds / 60);

  return {
    hours: Math.floor(totalMinutes / 60),
    minutes: totalMinutes % 60,
  };
};

export const getLifespan = (author: {
  bornYear?: number | null;
  deathYear?: number | null;
}): { born?: number; died?: number } => ({
  ...(author.bornYear ? { born: author.bornYear } : {}),
  ...(author.deathYear ? { died: author.deathYear } : {}),
});

/** Ratings arrive on a 0-5 scale. */
export const formatRating = (rating?: number | null): string | undefined =>
  typeof rating === 'number' && rating > 0 ? rating.toFixed(1) : undefined;

export const hasRequestableFormat = (
  book: Pick<BookDetails, 'editions'>
): boolean =>
  (book.editions.audiobook?.length ?? 0) > 0 ||
  (book.editions.ebook?.length ?? 0) > 0;
