import type { BookDetails } from '@server/books/interfaces/book';
import { MediaType } from '@server/constants/media';
import type Media from '@server/entity/Media';
import type { MovieDetails } from '@server/models/Movie';
import type { TvDetails } from '@server/models/Tv';
import type { ComicSeries, MangaSeries } from '@server/serials/api/scriptorium';
import type { SerialMediaInfo } from '@server/serials/lib/mediaInfo';

type IssueMedia = Pick<
  Media,
  'mediaType' | 'tmdbId' | 'hardcoverId' | 'externalId'
>;

type ImageType = 'tmdb' | 'hardcover' | 'serial';

/** What the issue pages show of an issue's title, whatever its media type (fork: books, manga, comics). */
export interface IssueMediaView {
  title: string;
  year?: string;
  poster?: string | null;
  backdrop?: string | null;
  imageType: ImageType;
  href: string;
  /** TV: the issue names a season and episode; manga/comics: a volume or issue. */
  unitKind: 'season' | 'volume' | 'issue' | null;
}

type Details =
  | MovieDetails
  | TvDetails
  | BookDetails
  | (MangaSeries & { mediaInfo?: SerialMediaInfo })
  | (ComicSeries & { mediaInfo?: SerialMediaInfo });

/** The detail API an issue's title is read from, or null when the media has no id for it. */
export const issueMediaApi = (media: IssueMedia): string | null => {
  switch (media.mediaType) {
    case MediaType.MOVIE:
      return media.tmdbId ? `/api/v1/movie/${media.tmdbId}` : null;
    case MediaType.TV:
      return media.tmdbId ? `/api/v1/tv/${media.tmdbId}` : null;
    case MediaType.BOOK:
      return media.hardcoverId ? `/api/v1/book/${media.hardcoverId}` : null;
    case MediaType.MANGA:
      return media.externalId ? `/api/v1/manga/${media.externalId}` : null;
    case MediaType.COMIC:
      return media.externalId ? `/api/v1/comics/${media.externalId}` : null;
    default:
      return null;
  }
};

const tmdbPoster = (path?: string | null) =>
  path ? `https://image.tmdb.org/t/p/w600_and_h900_bestv2${path}` : null;
const tmdbBackdrop = (path?: string | null) =>
  path ? `https://image.tmdb.org/t/p/w1920_and_h800_multi_faces/${path}` : null;

export const issueMediaView = (
  media: IssueMedia,
  data: Details
): IssueMediaView => {
  switch (media.mediaType) {
    case MediaType.MOVIE: {
      const movie = data as MovieDetails;
      return {
        title: movie.title,
        year: movie.releaseDate?.slice(0, 4),
        poster: tmdbPoster(movie.posterPath),
        backdrop: tmdbBackdrop(movie.backdropPath),
        imageType: 'tmdb',
        href: `/movie/${movie.id}`,
        unitKind: null,
      };
    }
    case MediaType.BOOK: {
      const book = data as BookDetails;
      return {
        title: book.title,
        year: book.releaseYear ? String(book.releaseYear) : undefined,
        poster: book.coverUrl,
        imageType: 'hardcover',
        href: `/book/${book.id}`,
        unitKind: null,
      };
    }
    case MediaType.MANGA: {
      const manga = data as MangaSeries;
      return {
        title: manga.title,
        year: manga.year ? String(manga.year) : undefined,
        // mangaCoverUrl's order; not imported, so the node test runner (no @app paths) can load this file.
        poster:
          manga.cover?.large ??
          manga.cover?.medium ??
          manga.cover?.original ??
          manga.cover?.small ??
          null,
        backdrop: manga.bannerImage,
        imageType: 'serial',
        href: `/manga/${manga.id}`,
        unitKind: 'volume',
      };
    }
    case MediaType.COMIC: {
      const comic = data as ComicSeries;
      return {
        title: comic.name,
        year: comic.yearBegan ? String(comic.yearBegan) : undefined,
        poster: comic.image,
        imageType: 'serial',
        href: `/comics/${comic.cvId}`,
        unitKind: 'issue',
      };
    }
    default: {
      const tv = data as TvDetails;
      return {
        title: tv.name,
        year: tv.firstAirDate?.slice(0, 4),
        poster: tmdbPoster(tv.posterPath),
        backdrop: tmdbBackdrop(tv.backdropPath),
        imageType: 'tmdb',
        href: `/tv/${tv.id}`,
        unitKind: 'season',
      };
    }
  }
};
