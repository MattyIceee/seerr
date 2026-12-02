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
import { MediaStatus, MediaType } from '@server/constants/media';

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

const STATUS_RANK: Partial<Record<MediaStatus, number>> = {
  [MediaStatus.UNKNOWN]: 0,
  [MediaStatus.DELETED]: 0,
  [MediaStatus.PENDING]: 1,
  [MediaStatus.PROCESSING]: 2,
  [MediaStatus.PARTIALLY_AVAILABLE]: 3,
  [MediaStatus.AVAILABLE]: 4,
  [MediaStatus.BLOCKLISTED]: 4,
};

const mergedChoiceStatus = (
  ...statuses: (MediaStatus | undefined)[]
): MediaStatus | undefined =>
  statuses.reduce<MediaStatus | undefined>((best, status) => {
    if (status === undefined) {
      return best;
    }
    if (best === undefined) {
      return status;
    }
    return (STATUS_RANK[status] ?? 0) >= (STATUS_RANK[best] ?? 0)
      ? status
      : best;
  }, undefined);

const audioChoiceFromCandidate = (
  candidate: ScriptoriumAudioBookCandidate,
  linkedEdition?: BookEdition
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
    hardcoverEditionId:
      candidate.hardcoverEditionId ?? linkedEdition?.id ?? null,
    status: mergedChoiceStatus(linkedEdition?.status),
  };
};

const mergeAudioChoices = (
  audioCandidates: ScriptoriumAudioBookCandidate[],
  audiobookEditions: BookEdition[]
): { audioChoices?: BookAudioChoice[]; audiobook: BookEdition[] } => {
  if (audioCandidates.length === 0) {
    return { audiobook: audiobookEditions };
  }

  const byAsin = new Map<string, BookEdition>();
  const byEditionId = new Map<number, BookEdition>();

  for (const edition of audiobookEditions) {
    if (edition.asin) {
      byAsin.set(edition.asin, edition);
    }
    byEditionId.set(edition.id, edition);
  }

  const mergedAsins = new Set<string>();
  const mergedEditionIds = new Set<number>();
  const audioChoices = audioCandidates.map((candidate) => {
    mergedAsins.add(candidate.asin);
    const linkedEdition =
      (candidate.hardcoverEditionId != null
        ? byEditionId.get(candidate.hardcoverEditionId)
        : undefined) ?? byAsin.get(candidate.asin);
    if (linkedEdition) {
      mergedEditionIds.add(linkedEdition.id);
    }
    return audioChoiceFromCandidate(candidate, linkedEdition);
  });

  const audiobook = audiobookEditions.filter((edition) => {
    if (mergedEditionIds.has(edition.id)) {
      return false;
    }
    if (edition.asin && mergedAsins.has(edition.asin)) {
      return false;
    }
    return !edition.asin;
  });

  return { audioChoices, audiobook };
};

export const mapBookDetails = (
  book: ScriptoriumBook,
  media?: BookMedia,
  options: { audioCandidates?: ScriptoriumAudioBookCandidate[] } = {}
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

  const mergedAudio = mergeAudioChoices(
    options.audioCandidates ?? [],
    editions.audiobook
  );
  editions.audiobook = mergedAudio.audiobook;

  return {
    ...book,
    editions,
    ...(mergedAudio.audioChoices
      ? { audioChoices: mergedAudio.audioChoices }
      : {}),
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
