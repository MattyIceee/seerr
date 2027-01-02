import { MediaRequestStatus } from '@server/constants/media';
import type {
  CollectedVolume,
  ComicEdition,
  EditionKind,
  MangaEdition,
  MangaEditionBook,
} from '@server/serials/api/scriptorium';
import type { SerialRequestInfo } from '@server/serials/lib/mediaInfo';

/** A request modal row (`SerialUnitRow`), kept here so the server-side test runner can load this file. */
interface SerialUnitRow {
  unit: string;
  detail?: string | null;
}

/**
 * Collected Editions on series pages and in the request modal (fork, catalog plan §7). Comic and manga editions as
 * one shape; comics carry their volumes, manga load theirs from `volumesUrl` when opened.
 */
export interface EditionItem {
  sourceId: string;
  name: string;
  kind: EditionKind;
  publisher?: string | null;
  year?: number | null;
  unitCount?: number | null;
  /** Comics: "#1–54". */
  collectsLabel?: string | null;
  /** Manga: "≈ 3 volumes each". */
  note?: string | null;
  /** Comics: `gcd` or `metron`. */
  source?: string | null;
  /** Comics: every volume, contents or not. */
  volumes?: CollectedVolume[];
  /** Manga: the edition's books, fetched on demand. */
  volumesUrl?: string;
}

/** The edition Seerr sends with a request (Thoth's `edition`). */
export interface EditionRequestBody {
  sourceId: string;
  name: string;
  kind: EditionKind;
  unitCount?: number | null;
}

/** Section order: Standard first, then trades, hardcovers and the bigger formats. */
export const KIND_ORDER: EditionKind[] = [
  'standard',
  'tpb',
  'hardcover',
  'deluxe',
  'omnibus',
  'compendium',
  'kanzenban',
  'definitive',
  'new_edition',
  'colour',
  'box_set',
];

const yearOf = (date?: string | null) => {
  const year = Number(date?.slice(0, 4));
  return Number.isInteger(year) && year > 0 ? year : null;
};

export const fromComicEdition = (edition: ComicEdition): EditionItem => ({
  sourceId: edition.sourceId,
  name: edition.name,
  kind: edition.kind,
  publisher: edition.publisher,
  year: edition.year,
  unitCount: edition.unitCount ?? (edition.volumes.length || null),
  collectsLabel: edition.collectsLabel,
  source: edition.source,
  volumes: edition.volumes,
});

export const fromMangaEdition = (
  seriesId: number,
  edition: MangaEdition
): EditionItem => ({
  sourceId: edition.sourceId,
  name: edition.name,
  kind: edition.kind,
  publisher: edition.publisher,
  year: yearOf(edition.startDate),
  unitCount: edition.unitCount,
  note: edition.volumesNote,
  volumesUrl: `/api/v1/manga/series/${seriesId}/editions/${encodeURIComponent(
    edition.sourceId
  )}/volumes`,
});

/** Editions grouped by kind in `KIND_ORDER`, each group in the order scriptorium gave (oldest first). */
export const groupEditions = (editions: EditionItem[]) =>
  KIND_ORDER.map((kind) => ({
    kind,
    editions: editions.filter((edition) => edition.kind === kind),
  })).filter((group) => group.editions.length > 0);

/**
 * Editions a request can name. Manga's `standard` edition is the series' own volumes, already the modal's default
 * ("Standard"), so it is left out; every comic edition is a separate trade line.
 */
export const requestableEditions = (editions: EditionItem[]) =>
  editions.filter((edition) => edition.kind !== 'standard');

export const toEditionBody = (
  edition?: EditionItem
): EditionRequestBody | undefined =>
  edition && edition.kind !== 'standard'
    ? {
        sourceId: edition.sourceId,
        name: edition.name,
        kind: edition.kind,
        unitCount: edition.unitCount ?? null,
      }
    : undefined;

const LIVE = [
  MediaRequestStatus.PENDING,
  MediaRequestStatus.APPROVED,
  MediaRequestStatus.COMPLETED,
];

/**
 * An edition's standing from the series' requests (per-edition status, catalog plan §7): completed when any request
 * for it is (Thoth reported its units available), else approved / pending; `undefined` = never requested. Matched on
 * scriptorium's edition id, which Seerr stores with the request.
 */
export const editionStatus = (
  requests: SerialRequestInfo[] = [],
  sourceId: string
): MediaRequestStatus | undefined => {
  const statuses = requests
    .filter((request) => LIVE.includes(request.status))
    .filter((request) => request.serialRequest?.edition?.sourceId === sourceId)
    .map((request) => request.status as MediaRequestStatus);
  return LIVE.slice()
    .reverse()
    .find((status) => statuses.includes(status));
};

/** What a comic edition volume reprints, or `null` when that isn't known ("contents unknown"). */
export const contentsLabel = (volume: CollectedVolume): string | null => {
  if (volume.contentsKnown === false || volume.contents.length === 0) {
    return null;
  }
  return (
    volume.label ??
    volume.contents
      .map((part) =>
        part.thisSeries ? part.label : `${part.seriesName} ${part.label}`
      )
      .join('; ')
  );
};

/** A comic edition's volumes as request rows (one per number). */
export const comicVolumeRows = (edition: EditionItem): SerialUnitRow[] => [
  ...new Map(
    (edition.volumes ?? []).map((volume) => [
      volume.number,
      { unit: volume.number, detail: contentsLabel(volume) },
    ])
  ).values(),
];

/**
 * A manga edition's counted books as request rows. Thoth takes whole volume numbers only, so extras and ranged
 * numbers ("1-5") are left out; with none, the edition is requested whole.
 */
export const mangaVolumeRows = (books: MangaEditionBook[]): SerialUnitRow[] => [
  ...new Map(
    books
      .filter(
        (book) => book.countType === 'main' && /^\d+$/.test(book.number.trim())
      )
      .map((book) => [
        book.number.trim(),
        { unit: book.number.trim(), detail: book.subtitle ?? null },
      ])
  ).values(),
];
