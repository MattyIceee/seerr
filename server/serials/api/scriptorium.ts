import ScriptoriumAPI from '@server/books/api/scriptorium';
import { getSettings } from '@server/lib/settings';

/** scriptorium's manga and comic shapes (its `openapi.json`), only the fields Seerr reads. */
export interface MangaCover {
  small?: string | null;
  medium?: string | null;
  large?: string | null;
  original?: string | null;
}

export interface MangaSummary {
  id: number;
  title: string;
  nativeTitle?: string | null;
  format: string;
  status: string;
  contentRating?: string | null;
  year?: number | null;
  authors: string[];
  cover?: MangaCover | null;
  rating?: number | null;
  finalVolume?: number | null;
  totalChapters?: number | null;
  licensedEn: boolean;
}

export interface MangaSeries extends MangaSummary {
  alternativeTitles?: string[];
  description?: string | null;
  artists?: string[];
  genres?: string[];
  tags?: { id: number; name: string }[];
  publishers?: {
    name: string;
    language?: string | null;
    note?: string | null;
  }[];
  links?: { url: string; name?: string | null; type?: string | null }[];
  credits?: { name: string; url: string; license?: string | null }[];
  /** MyAnimeList, AniList and MangaUpdates scores (0–100), in that order (scriptorium 0.1.19). */
  sourceRatings?: MangaSourceRating[];
  /** AniList's banner image, the detail page background (scriptorium 0.1.19). */
  bannerImage?: string | null;
}

/** `GET /v1/manga/series/{id}/related` (scriptorium 0.1.22): AniList recommendations and MangaBaka relations. */
export interface MangaRelated {
  recommendations: MangaSummary[];
  relations: { relation: string; series: MangaSummary }[];
}

/** `GET /v1/comics/series/{cvId}/related` (scriptorium 0.1.22): Metron's associated series; scriptorium 0.1.23 adds
 * other series by the first issue's writers and artists. */
export interface ComicRelated {
  results: ComicSummary[];
  fromCreators?: ComicSummary[];
  creators?: string[];
}

/** One member of a collection (scriptorium 0.1.31): its place in publication order and how it joins. */
export interface CollectionMember<T> {
  position: number;
  /** `root`; manga: `sequel`, `prequel`, `parent`, `main`, `side_story`, `spin_off`; comics: `volume`, `continuation`. */
  relation: string;
  series: T;
}

/** `GET /v1/manga/series/{id}/collection` (scriptorium 0.1.31): 404 when the series stands alone. */
export interface MangaCollection {
  name: string;
  rootId: number;
  overview?: string | null;
  members: CollectionMember<MangaSummary>[];
  totalMembers: number;
  truncated: boolean;
}

/** `GET /v1/comics/series/{cvId}/collection` (scriptorium 0.1.31): a title's relaunches and volumes. */
export interface ComicCollection {
  name: string;
  rootCvId: number;
  overview?: string | null;
  members: CollectionMember<ComicSummary>[];
  totalMembers: number;
  truncated: boolean;
}

export interface MangaSourceRating {
  source: 'myAnimeList' | 'aniList' | 'mangaUpdates' | string;
  rating: number;
  url: string;
}

export interface ChapterRange {
  from: number;
  to: number;
}

export interface MangaChapterTitle {
  chapter: number;
  title: string;
}

export interface MangaVolume {
  volume: number;
  chapters?: [number, number] | null;
  extraChapters?: number[];
  jpDate?: string | null;
  enDate?: string | null;
  /** From Wikipedia's chapter list (scriptorium 0.1.20). */
  chapterTitles?: MangaChapterTitle[];
}

export interface MangaVolumeMap {
  mode: 'volumes' | 'chapters';
  volumes: MangaVolume[];
  loose?: ChapterRange | null;
  looseChapterTitles?: MangaChapterTitle[];
}

export interface MangaTag {
  id: number;
  name: string;
  /** The tag's place in MangaBaka's tree, e.g. "Themes > Sports". */
  path?: string | null;
  isGenre?: boolean;
  seriesCount?: number;
}

/** A genre for genre cards and pickers: series among the asked content ratings, the cover of its most popular one. */
export interface MangaGenre extends MangaTag {
  cover?: MangaCover | null;
  coverSeriesId?: number | null;
}

export interface MangaPublisherSummary {
  id: number;
  name: string;
  kind?: string | null;
  medium?: 'digital' | 'physical' | 'both' | null;
  seriesCount: number;
}

export interface ComicPublisher {
  id: number;
  name: string;
  seriesCount: number;
}

export interface ComicImprint {
  name: string;
  publisherId?: number | null;
  publisher?: string | null;
  seriesCount: number;
}

/** A Metron genre with its series count and the newest released cover among its series. */
export interface ComicGenre {
  id: number;
  name: string;
  seriesCount: number;
  image?: string | null;
}

export interface SerialPage<T> {
  page: number;
  totalPages: number;
  totalResults: number;
  results: T[];
}

export interface SerialListSummary {
  slug: string;
  name: string;
  media: 'manga' | 'comic';
  kind: string;
  source: string;
  refreshedAt?: string | null;
}

export interface SerialListPage<T> extends SerialPage<T> {
  list: SerialListSummary;
}

export interface ComicSummary {
  cvId: number;
  metronId?: number | null;
  name: string;
  displayName: string;
  yearBegan?: number | null;
  yearEnd?: number | null;
  seriesType?: string | null;
  publisher?: string | null;
  issueCount?: number | null;
  image?: string | null;
}

export interface ComicSeries extends ComicSummary {
  status: string;
  imprint?: string | null;
  description?: string | null;
  genres?: string[];
  links?: { site: string; url: string }[];
  credits?: { name: string; url?: string | null }[];
}

export interface ComicIssue {
  cvIssueId?: number | null;
  metronIssueId?: number | null;
  number: string;
  title?: string | null;
  coverDate?: string | null;
  storeDate?: string | null;
  image?: string | null;
}

export interface ComicIssueList {
  issues: ComicIssue[];
}

export interface ComicListEntry {
  series: ComicSummary;
  issues: {
    metronIssueId: number;
    number: string;
    storeDate?: string | null;
    image?: string | null;
  }[];
}

type Params = Record<string, string | number | undefined>;

const clean = (params: Params) =>
  Object.fromEntries(
    Object.entries(params).filter(
      ([, value]) => value !== undefined && value !== ''
    )
  );

/** `/v1/manga/*` and `/v1/comics/*` on the books scriptorium connection. `null` = scriptorium's 404. */
class SerialsAPI extends ScriptoriumAPI {
  public getMangaLists = () =>
    this.request<SerialListSummary[]>('/v1/manga/lists');

  public getMangaList = (slug: string, page: number) =>
    this.getResource<SerialListPage<MangaSummary>>(
      `/v1/manga/lists/${encodeURIComponent(slug)}`,
      { params: { page } }
    );

  public discoverManga = (params: Params) =>
    this.request<SerialPage<MangaSummary>>('/v1/manga/discover', {
      params: clean(params),
    });

  public searchManga = (q: string, page: number) =>
    this.request<SerialPage<MangaSummary>>('/v1/manga/search', {
      params: { q, page },
    });

  public getMangaGenres = (params: Params = {}) =>
    this.request<MangaGenre[]>('/v1/manga/genres', { params: clean(params) });

  public getMangaTags = (params: Params) =>
    this.request<MangaTag[]>('/v1/manga/tags', { params: clean(params) });

  public getMangaPublishers = (params: Params) =>
    this.request<MangaPublisherSummary[]>('/v1/manga/publishers', {
      params: clean(params),
    });

  public getMangaSeries = (id: number) =>
    this.getResource<MangaSeries>(`/v1/manga/series/${id}`);

  public getMangaVolumes = (id: number) =>
    this.getResource<MangaVolumeMap>(`/v1/manga/series/${id}/volumes`);

  public getMangaRelated = (id: number) =>
    this.getResource<MangaRelated>(`/v1/manga/series/${id}/related`);

  public getMangaCollection = (id: number) =>
    this.getResource<MangaCollection>(`/v1/manga/series/${id}/collection`);

  public getComicLists = () =>
    this.request<SerialListSummary[]>('/v1/comics/lists');

  public getComicList = (slug: string, page: number) =>
    this.getResource<SerialListPage<ComicListEntry>>(
      `/v1/comics/lists/${encodeURIComponent(slug)}`,
      { params: { page } }
    );

  public discoverComics = (params: Params) =>
    this.request<SerialPage<ComicSummary>>('/v1/comics/discover', {
      params: clean(params),
    });

  public getComicPublishers = (params: Params) =>
    this.request<ComicPublisher[]>('/v1/comics/publishers', {
      params: clean(params),
    });

  public getComicImprints = (params: Params) =>
    this.request<ComicImprint[]>('/v1/comics/imprints', {
      params: clean(params),
    });

  public getComicGenres = () => this.request<ComicGenre[]>('/v1/comics/genres');

  public searchComics = (q: string, page: number) =>
    this.request<SerialPage<ComicSummary>>('/v1/comics/search', {
      params: { q, page },
    });

  public getComicSeries = (cvId: number) =>
    this.getResource<ComicSeries>(`/v1/comics/series/${cvId}`);

  public getComicIssues = (cvId: number) =>
    this.getResource<ComicIssueList>(`/v1/comics/series/${cvId}/issues`);

  public getComicRelated = (cvId: number) =>
    this.getResource<ComicRelated>(`/v1/comics/series/${cvId}/related`);

  public getComicCollection = (cvId: number) =>
    this.getResource<ComicCollection>(`/v1/comics/series/${cvId}/collection`);
}

/**
 * How long Seerr waits for scriptorium's manga and comic answers. A series nobody has opened yet takes scriptorium
 * several rate-limited Metron/ComicVine calls (15–25 s seen live), well past Seerr's usual 10 s request timeout.
 */
export const SERIALS_TIMEOUT_MS = 45_000;

export const createSerialsClient = (): SerialsAPI =>
  new SerialsAPI({
    ...getSettings().books.scriptorium,
    timeout: Math.max(
      SERIALS_TIMEOUT_MS,
      getSettings().network.apiRequestTimeout
    ),
  });

export type SerialsClient = Pick<
  SerialsAPI,
  | 'getMangaLists'
  | 'getMangaList'
  | 'discoverManga'
  | 'searchManga'
  | 'getMangaGenres'
  | 'getMangaTags'
  | 'getMangaPublishers'
  | 'getMangaSeries'
  | 'getMangaVolumes'
  | 'getMangaRelated'
  | 'getMangaCollection'
  | 'getComicLists'
  | 'getComicList'
  | 'discoverComics'
  | 'getComicPublishers'
  | 'getComicImprints'
  | 'getComicGenres'
  | 'searchComics'
  | 'getComicSeries'
  | 'getComicIssues'
  | 'getComicRelated'
  | 'getComicCollection'
>;

export default SerialsAPI;
