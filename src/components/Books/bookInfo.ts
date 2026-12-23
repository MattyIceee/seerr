import type { BookDetails, BookEdition } from '@server/books/interfaces/book';
import { MediaStatus } from '@server/constants/media';
import {
  getAudioOptions,
  isAudioChoice,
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
