import type {
  ScriptoriumAudioBookCandidate,
  ScriptoriumBook,
  ScriptoriumBookSummary,
  ScriptoriumEdition,
  ScriptoriumSeries,
} from '@server/books/api/scriptorium';
import type {
  BookAudioChoice,
  BookDetails,
  BookEdition,
  BookMedia,
  BookSeriesBook,
  BookSeriesDetails,
  BookSummary,
} from '@server/books/interfaces/book';
import { MediaType } from '@server/constants/media';
import type Edition from '@server/entity/books/Edition';

const findMedia = (media: BookMedia[], hardcoverId: number) =>
  media.find(
    (item) =>
      item.hardcoverId === hardcoverId && item.mediaType === MediaType.BOOK
  );

const mapEdition = (
  edition: ScriptoriumEdition,
  media?: BookMedia
): BookEdition => {
  const localEdition = media?.editions?.find(
    (item) =>
      item.hardcoverEditionId === edition.id && item.format === edition.format
  );

  return {
    ...edition,
    ...(localEdition ? { status: localEdition.status } : {}),
  };
};

export const mapBookSummary = (
  book: ScriptoriumBookSummary,
  media?: BookMedia
): BookSummary => ({
  ...book,
  mediaType: 'book',
  mediaInfo: media,
});

const audioChoiceFromCandidate = (
  candidate: ScriptoriumAudioBookCandidate,
  linkedEdition?: BookEdition,
  localEdition?: Edition
): BookAudioChoice => {
  const runtimeSeconds =
    typeof candidate.runtimeMin === 'number' ? candidate.runtimeMin * 60 : null;

  return {
    asin: candidate.asin,
    title: candidate.title,
    subtitle: candidate.subtitle ?? null,
    authors: candidate.authors,
    narrators: candidate.narrators,
    coverUrl: candidate.coverUrl ?? linkedEdition?.coverUrl ?? null,
    releaseDate: candidate.releaseDate ?? linkedEdition?.releaseDate ?? null,
    runtimeMin: candidate.runtimeMin ?? null,
    audioSeconds: linkedEdition?.audioSeconds ?? runtimeSeconds,
    language: candidate.language ?? linkedEdition?.language ?? null,
    abridged: candidate.abridged ?? null,
    rating: candidate.rating ?? null,
    ratingsCount: candidate.ratingsCount ?? 0,
    titleMatch: candidate.titleMatch ?? false,
    // The library's edition first: the Hardcover edition it is filed under is
    // then this choice and not listed again.
    hardcoverEditionId:
      localEdition?.hardcoverEditionId ??
      candidate.hardcoverEditionId ??
      linkedEdition?.id ??
      null,
    status: localEdition ? localEdition.status : linkedEdition?.status,
  };
};

/** Audible choices for a book, linked to the matching Hardcover audiobook editions. */
export const mapAudioChoices = (
  book: ScriptoriumBook,
  candidates: ScriptoriumAudioBookCandidate[],
  media?: BookMedia
): BookAudioChoice[] => {
  const editions = book.editions.audiobook.map((edition) =>
    mapEdition(edition, media)
  );

  const localEditions = (media?.editions ?? []).filter(
    (edition) => edition.format === 'audiobook'
  );
  const asins = new Set(candidates.map((candidate) => candidate.asin));
  // Editions whose own recording is listed: their status belongs to that one,
  // whatever Hardcover edition they are filed under.
  const claimed = new Set(
    localEditions
      .filter((edition) => edition.asin && asins.has(edition.asin))
      .map((edition) => edition.hardcoverEditionId)
  );

  return candidates.map((candidate) => {
    const localEdition = localEditions.find(
      (edition) => edition.asin === candidate.asin
    );
    const linkedEdition =
      editions.find((edition) => edition.id === candidate.hardcoverEditionId) ??
      editions.find((edition) => edition.asin === candidate.asin);

    return audioChoiceFromCandidate(
      candidate,
      linkedEdition && !localEdition && claimed.has(linkedEdition.id)
        ? { ...linkedEdition, status: undefined }
        : linkedEdition,
      localEdition
    );
  });
};

export const mapBookDetails = (
  book: ScriptoriumBook,
  media?: BookMedia
): BookDetails => {
  const editions: BookDetails['editions'] = {
    audiobook: [],
    ebook: [],
  };

  for (const format of ['audiobook', 'ebook', 'physical'] as const) {
    const mappedEditions = (book.editions[format] ?? []).map((edition) =>
      mapEdition(edition, media)
    );

    if (format === 'audiobook' || format === 'ebook') {
      editions[format] = mappedEditions;
    } else if (mappedEditions.length > 0) {
      editions[format] = mappedEditions;
    }
  }

  return {
    ...book,
    editions,
    mediaInfo: media,
  };
};

export const mapBookSeries = (
  series: ScriptoriumSeries,
  media: BookMedia[]
): BookSeriesDetails => {
  const books: BookSeriesBook[] = series.books
    .map((book) => {
      const position = book.series.find(
        (item) => item.id === series.id
      )?.position;

      return {
        ...mapBookSummary(book, findMedia(media, book.id)),
        ...(typeof position === 'number' ? { position } : {}),
      };
    })
    .sort(
      (first, second) =>
        (first.position ?? Number.MAX_SAFE_INTEGER) -
        (second.position ?? Number.MAX_SAFE_INTEGER)
    );

  return {
    ...series,
    books,
  };
};
