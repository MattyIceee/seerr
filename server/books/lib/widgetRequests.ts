import TheMovieDb from '@server/api/themoviedb';
import ScriptoriumAPI, {
  type ScriptoriumBookSummary,
} from '@server/books/api/scriptorium';
import type { BookEditionRequest } from '@server/books/interfaces/book';
import type { BookFormat } from '@server/books/lib/permissionsExt';
import { attachBookEditionRequests } from '@server/books/lib/requestEditions';
import { booksEnabled } from '@server/books/lib/switch';
import {
  MediaRequestStatus,
  MediaStatus,
  MediaType,
} from '@server/constants/media';
import { getRepository } from '@server/datasource';
import { MediaRequest } from '@server/entity/MediaRequest';
import type { User } from '@server/entity/User';
import { Permission } from '@server/lib/permissions';
import { getSettings } from '@server/lib/settings';
import logger from '@server/logger';
import {
  createSerialsClient,
  type SerialsClient,
} from '@server/serials/api/scriptorium';
import { comicsEnabled, mangaEnabled } from '@server/serials/lib/switch';

export interface WidgetRequest {
  id: number;
  type: MediaType;
  status: string;
  availability: string;
  downloading: boolean;
  is4k: boolean;
  /** Null when the title's metadata could not be loaded. */
  title: string | null;
  /** The authors of a book. */
  subtitle: string | null;
  year: number | null;
  posterUrl: string | null;
  backdropUrl: string | null;
  url: string;
  createdAt: Date;
  updatedAt: Date;
  requestedBy: { id: number; displayName: string; avatar: string } | null;
  /** The requested editions of a book; empty for movies and TV. */
  formats: {
    format: BookFormat;
    status: string;
    availability: string;
  }[];
}

interface Metadata {
  title: string;
  subtitle: string | null;
  year: number | null;
  posterUrl: string | null;
  backdropUrl: string | null;
}

type ListedRequest = MediaRequest & { editionRequests?: BookEditionRequest[] };

export type WidgetBookClient = Pick<ScriptoriumAPI, 'getBooksBatch'>;
export type WidgetTmdbClient = Pick<TheMovieDb, 'getMovie' | 'getTvShow'>;
export type WidgetSerialsClient = Pick<
  SerialsClient,
  'getMangaSeries' | 'getComicSeries'
>;

const SERIAL_TYPES = [MediaType.MANGA, MediaType.COMIC];
const isSerial = (type: MediaType) => SERIAL_TYPES.includes(type);

const requestStatusName = (status: MediaRequestStatus): string =>
  (MediaRequestStatus[status] ?? 'unknown').toLowerCase();

const mediaStatusName = (status?: MediaStatus): string =>
  (MediaStatus[status ?? MediaStatus.UNKNOWN] ?? 'unknown').toLowerCase();

const tmdbImage = (size: string, path?: string | null): string | null =>
  path ? `https://image.tmdb.org/t/p/${size}${path}` : null;

const yearOf = (date?: string | null): number | null =>
  Number(date?.slice(0, 4)) || null;

/** An absolute URL when Seerr knows its own address, else a path. */
const absoluteUrl = (url: string): string =>
  /^https?:\/\//.test(url)
    ? url
    : `${getSettings().main.applicationUrl.replace(/\/+$/, '')}/${url.replace(/^\/+/, '')}`;

const listRequests = async (
  user: User,
  pending: boolean,
  take: number,
  types: MediaType[]
): Promise<MediaRequest[]> => {
  const query = getRepository(MediaRequest)
    .createQueryBuilder('request')
    .leftJoinAndSelect('request.media', 'media')
    .leftJoinAndSelect('request.requestedBy', 'requestedBy')
    .where(
      pending ? 'request.status = :pending' : 'request.status != :pending',
      { pending: MediaRequestStatus.PENDING }
    )
    .andWhere('request.type IN (:...types)', { types })
    // As in upstream's list: a blocklisted title is not shown.
    .andWhere(
      '((request.is4k = false AND media.status != :blocklisted) OR (request.is4k = true AND media.status4k != :blocklisted))',
      { blocklisted: MediaStatus.BLOCKLISTED }
    );

  if (
    !user.hasPermission([Permission.MANAGE_REQUESTS, Permission.REQUEST_VIEW], {
      type: 'or',
    })
  ) {
    query.andWhere('requestedBy.id = :userId', { userId: user.id });
  }

  return query
    .orderBy(pending ? 'request.createdAt' : 'request.updatedAt', 'DESC')
    .addOrderBy('request.id', 'DESC')
    .take(take)
    .getMany();
};

const mapBook = (book: ScriptoriumBookSummary): Metadata => ({
  title: book.title,
  subtitle: book.authors.map((author) => author.name).join(', ') || null,
  year: book.releaseYear ?? null,
  posterUrl: book.coverUrl ?? null,
  backdropUrl: null,
});

const loadTitle = async (
  tmdb: WidgetTmdbClient,
  type: MediaType,
  tmdbId: number
): Promise<Metadata> => {
  if (type === MediaType.MOVIE) {
    const movie = await tmdb.getMovie({ movieId: tmdbId });
    return {
      title: movie.title,
      subtitle: null,
      year: yearOf(movie.release_date),
      posterUrl: tmdbImage('w154', movie.poster_path),
      backdropUrl: tmdbImage('w780', movie.backdrop_path),
    };
  }

  const show = await tmdb.getTvShow({ tvId: tmdbId });
  return {
    title: show.name,
    subtitle: null,
    year: yearOf(show.first_air_date),
    posterUrl: tmdbImage('w154', show.poster_path),
    backdropUrl: tmdbImage('w780', show.backdrop_path),
  };
};

const mediaIdOf = (
  request: MediaRequest
): number | string | null | undefined =>
  request.type === MediaType.BOOK
    ? request.media.hardcoverId
    : isSerial(request.type)
      ? request.media.externalId
      : request.media.tmdbId;

/** A manga or comic series from scriptorium (cached there). */
const loadSerial = async (
  serials: WidgetSerialsClient,
  type: MediaType,
  id: number
): Promise<Metadata | undefined> => {
  if (type === MediaType.MANGA) {
    const series = await serials.getMangaSeries(id);
    const cover = series?.cover;
    return series
      ? {
          title: series.title,
          subtitle: series.authors.join(', ') || null,
          year: series.year ?? null,
          posterUrl:
            cover?.large ??
            cover?.medium ??
            cover?.original ??
            cover?.small ??
            null,
          backdropUrl: series.bannerImage ?? null,
        }
      : undefined;
  }
  const series = await serials.getComicSeries(id);
  return series
    ? {
        title: series.displayName,
        subtitle: series.publisher ?? null,
        year: series.yearBegan ?? null,
        posterUrl: series.image ?? null,
        backdropUrl: null,
      }
    : undefined;
};

const keyOf = (request: MediaRequest): string =>
  `${request.type}:${mediaIdOf(request)}`;

/** Every title once: books in one call, the rest from Seerr's TMDB cache. */
const loadMetadata = async (
  requests: MediaRequest[],
  tmdb: WidgetTmdbClient,
  bookClient: () => WidgetBookClient,
  serialsClient: () => WidgetSerialsClient
): Promise<Map<string, Metadata>> => {
  const metadata = new Map<string, Metadata>();
  const unique = [
    ...new Map(requests.map((request) => [keyOf(request), request])).values(),
  ];
  const bookIds = unique
    .filter((request) => request.type === MediaType.BOOK)
    .map(mediaIdOf)
    .filter((id): id is number => id != null);
  // A title that fails is still listed, without its details.
  const warn = (key: string, error: unknown) =>
    logger.warn('Unable to load details for the requests widget', {
      label: 'API',
      key,
      errorMessage: error instanceof Error ? error.message : 'Unknown error',
    });

  const loadBooks = async () => {
    if (bookIds.length === 0) {
      return;
    }

    try {
      for (const book of await bookClient().getBooksBatch(bookIds)) {
        metadata.set(`${MediaType.BOOK}:${book.id}`, mapBook(book));
      }
    } catch (error) {
      warn('books', error);
    }
  };

  await Promise.all([
    loadBooks(),
    ...unique
      .filter((request) => request.type !== MediaType.BOOK)
      .map(async (request) => {
        const id = Number(mediaIdOf(request));

        if (!id) {
          return;
        }

        try {
          const found = isSerial(request.type)
            ? await loadSerial(serialsClient(), request.type, id)
            : await loadTitle(tmdb, request.type, id);
          if (found) {
            metadata.set(keyOf(request), found);
          }
        } catch (error) {
          warn(keyOf(request), error);
        }
      }),
  ]);

  return metadata;
};

const mapRequest = (
  request: ListedRequest,
  metadata?: Metadata
): WidgetRequest => {
  const { media, requestedBy } = request;
  const downloads = request.is4k
    ? media.downloadStatus4k
    : media.downloadStatus;

  return {
    id: request.id,
    type: request.type,
    status: requestStatusName(request.status),
    availability: mediaStatusName(request.is4k ? media.status4k : media.status),
    downloading: (downloads ?? []).length > 0,
    is4k: request.is4k,
    title: metadata?.title ?? null,
    subtitle: metadata?.subtitle ?? null,
    year: metadata?.year ?? null,
    posterUrl: metadata?.posterUrl ?? null,
    backdropUrl: metadata?.backdropUrl ?? null,
    url: absoluteUrl(
      `/${request.type === MediaType.COMIC ? 'comics' : request.type}/${mediaIdOf(request)}`
    ),
    createdAt: request.createdAt,
    updatedAt: request.updatedAt,
    requestedBy: requestedBy
      ? {
          id: requestedBy.id,
          displayName: requestedBy.displayName,
          avatar: absoluteUrl(requestedBy.avatar),
        }
      : null,
    formats: (request.editionRequests ?? []).map((edition) => ({
      format: edition.format,
      status: requestStatusName(edition.status),
      availability: mediaStatusName(edition.editionStatus),
    })),
  };
};

/**
 * Requests for a dashboard widget, complete enough to show without further
 * calls: up to `take` pending ones, then up to `take` others, newest first.
 */
export const getWidgetRequests = async (
  user: User,
  { take, mediaType }: { take: number; mediaType: MediaType | 'all' },
  tmdb: WidgetTmdbClient = new TheMovieDb(),
  bookClient: () => WidgetBookClient = () =>
    new ScriptoriumAPI(getSettings().books.scriptorium),
  serialsClient: () => WidgetSerialsClient = createSerialsClient
): Promise<WidgetRequest[]> => {
  const enabled: Partial<Record<MediaType, () => boolean>> = {
    [MediaType.BOOK]: booksEnabled,
    [MediaType.MANGA]: mangaEnabled,
    [MediaType.COMIC]: comicsEnabled,
  };
  const types = [
    MediaType.MOVIE,
    MediaType.TV,
    MediaType.BOOK,
    MediaType.MANGA,
    MediaType.COMIC,
  ].filter(
    (type) =>
      (mediaType === 'all' || mediaType === type) && (enabled[type]?.() ?? true)
  );

  if (types.length === 0) {
    return [];
  }

  const requests: ListedRequest[] = await attachBookEditionRequests([
    ...(await listRequests(user, true, take, types)),
    ...(await listRequests(user, false, take, types)),
  ]);
  const metadata = await loadMetadata(
    requests,
    tmdb,
    bookClient,
    serialsClient
  );

  return requests.map((request) =>
    mapRequest(request, metadata.get(keyOf(request)))
  );
};
