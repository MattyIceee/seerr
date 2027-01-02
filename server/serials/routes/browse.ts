import { ScriptoriumError } from '@server/books/api/scriptorium';
import { MediaType } from '@server/constants/media';
import {
  QuotaRestrictedError,
  RequestPermissionError,
} from '@server/entity/MediaRequest';
import { Permission } from '@server/lib/permissions';
import logger from '@server/logger';
import {
  createSerialsClient,
  type SerialsClient,
} from '@server/serials/api/scriptorium';
import {
  createThothClient,
  thothConfigured,
  type ThothClient,
} from '@server/serials/api/thoth';
import {
  requestCollection,
  serialCollection,
  type CollectionRequestBody,
} from '@server/serials/lib/collection';
import {
  EditionIdSchema,
  comicEditions,
  mangaEditionVolumes,
  mangaEditions,
} from '@server/serials/lib/editions';
import { serialMediaInfo } from '@server/serials/lib/mediaInfo';
import {
  SerialNotFoundError,
  SerialRequestValidationError,
  SerialsDisabledError,
  ThothNotConfiguredError,
  requestSerial,
  type SerialMediaType,
  type SerialRequestBody,
} from '@server/serials/lib/serialRequest';
import { comicsEnabled, mangaEnabled } from '@server/serials/lib/switch';
import type { NextFunction, Request, Response } from 'express';
import { Router } from 'express';
import { z } from 'zod';

const PageSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
});

const SearchSchema = PageSchema.extend({
  query: z.string().trim().min(1),
});

const IdSchema = z.coerce.number().int().positive();

/** A comma-separated list (IDs or keys) as scriptorium takes it. */
const List = z.string().trim().max(2000).optional();
const Flag = z.enum(['true', 'false']).optional();

const MangaDiscoverSchema = PageSchema.extend({
  format: List,
  genre: List,
  tag: List,
  excludeTag: List,
  demographic: List,
  status: List,
  yearFrom: z.coerce.number().int().optional(),
  yearTo: z.coerce.number().int().optional(),
  ratingMin: z.coerce.number().int().min(0).max(100).optional(),
  ratingCountMin: z.coerce.number().int().min(0).optional(),
  contentRating: List,
  publisher: List,
  licensedEn: Flag,
  printOnly: Flag,
  animeExists: Flag,
  language: List,
  volumesMin: z.coerce.number().int().min(0).optional(),
  volumesMax: z.coerce.number().int().min(0).optional(),
  sort: z
    .enum(['popular', 'rating', 'newest', 'updated', 'rising', 'title'])
    .optional(),
});

const ComicDiscoverSchema = PageSchema.extend({
  publisher: z.string().trim().max(200).optional(),
  publisherId: List,
  imprint: List,
  year: z.coerce.number().int().optional(),
  yearFrom: z.coerce.number().int().optional(),
  yearTo: z.coerce.number().int().optional(),
  seriesType: List,
  status: List,
  issuesMin: z.coerce.number().int().min(0).optional(),
  issuesMax: z.coerce.number().int().min(0).optional(),
  genre: List,
  activeWithin: z.coerce.number().int().min(1).max(3660).optional(),
  sort: z.enum(['name', 'newest', 'recent', 'issues']).optional(),
});

const ContentRatingSchema = z.object({ contentRating: List });

const MangaTagsSchema = z.object({
  q: z.string().trim().max(200).optional(),
  ids: List,
  contentRating: List,
  limit: z.coerce.number().int().min(1).max(200).optional(),
});

const PublisherLookupSchema = z.object({
  q: z.string().trim().max(200).optional(),
  ids: List,
  language: z.string().trim().max(16).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});

const ImprintsSchema = z.object({ publisher: List });

type Load = (client: SerialsClient, req: Request) => Promise<unknown | null>;

/**
 * Read-only proxies to scriptorium (fork). A scriptorium 400 is passed on as 400, its
 * 404 (or `null`) as 404, anything else as 500. Requests and availability are not built yet.
 */
const proxy =
  (label: string, createClient: () => SerialsClient, load: Load) =>
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await load(createClient(), req);
      if (data === null) {
        return next({ status: 404, message: `${label} not found.` });
      }
      return res.status(200).json(data);
    } catch (error) {
      if (error instanceof ZodRequestError) {
        return res.status(400).json({ message: error.message });
      }
      if (error instanceof ScriptoriumError && error.status === 400) {
        return res.status(400).json({ message: error.message });
      }
      logger.debug(`Something went wrong retrieving ${label}`, {
        label: 'API',
        errorMessage: error.message,
      });
      return next({ status: 500, message: `Unable to retrieve ${label}.` });
    }
  };

class ZodRequestError extends Error {}

const parse = <T extends z.ZodTypeAny>(
  schema: T,
  value: unknown
): z.infer<T> => {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new ZodRequestError('Invalid request parameters.');
  }
  return parsed.data;
};

/** Cards get `mediaType` so Seerr's shared grids and search can tell them apart. */
const withMediaType = <T extends object, P extends { results: T[] }>(
  data: P,
  mediaType: 'manga' | 'comic'
) => ({
  ...data,
  results: data.results.map((result) => ({
    ...result,
    // Comic cards are keyed by ComicVine volume ID like their detail page.
    ...('cvId' in result ? { id: result.cvId } : {}),
    mediaType,
  })),
});

const gate =
  (enabled: () => boolean, name: string) =>
  (_req: Request, res: Response, next: NextFunction) =>
    enabled()
      ? next()
      : res.status(404).json({ message: `${name} are disabled` });

/** `GET /thoth-options`: Thoth's root folders and profiles, for advanced requesters to choose from. */
const thothOptionsRoute =
  (createThoth: () => ThothClient) =>
  async (req: Request, res: Response, next: NextFunction) => {
    const user = req.user as NonNullable<Request['user']>;
    if (
      !user.hasPermission(
        [Permission.REQUEST_ADVANCED, Permission.MANAGE_REQUESTS],
        { type: 'or' }
      )
    ) {
      return next({ status: 403, message: 'Not allowed.' });
    }
    if (!thothConfigured()) {
      return next({ status: 503, message: 'Thoth is not configured.' });
    }
    try {
      const thoth = createThoth();
      const [rootFolders, profiles] = await Promise.all([
        thoth.getRootFolders(),
        thoth.getProfiles(),
      ]);
      return res.status(200).json({ rootFolders, profiles });
    } catch (error) {
      return next({ status: 502, message: error.message });
    }
  };

const requestErrorStatus = (error: unknown) =>
  error instanceof SerialsDisabledError || error instanceof SerialNotFoundError
    ? 404
    : error instanceof SerialRequestValidationError
      ? 400
      : error instanceof RequestPermissionError ||
          error instanceof QuotaRestrictedError
        ? 403
        : error instanceof ThothNotConfiguredError ||
            error instanceof ScriptoriumError
          ? 503
          : 500;

/** `POST /series/:id/collection/request`: one whole-series request per collection member not yet requested. */
const collectionRequestRoute =
  (
    type: SerialMediaType,
    createClient: () => SerialsClient,
    createThoth: () => ThothClient
  ) =>
  async (req: Request, res: Response, next: NextFunction) => {
    const id = IdSchema.safeParse(req.params.id);
    if (!id.success) {
      return next({ status: 400, message: 'Invalid request parameters.' });
    }
    try {
      const result = await requestCollection(
        type,
        id.data,
        req.body as CollectionRequestBody,
        req.user as NonNullable<Request['user']>,
        { scriptorium: createClient, thoth: createThoth }
      );
      if (!result) {
        return next({ status: 404, message: 'Collection not found.' });
      }
      return res.status(201).json(result);
    } catch (error) {
      const status = requestErrorStatus(error);
      if (status === 500) {
        logger.error('Failed to request a serial collection', {
          label: 'API',
          errorMessage: error.message,
        });
      }
      return next({ status, message: error.message });
    }
  };

/** `POST /request`: records a manga or comic request (and sends an auto-approved one to Thoth). */
const requestRoute =
  (
    type: SerialMediaType,
    createClient: () => SerialsClient,
    createThoth: () => ThothClient
  ) =>
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const request = await requestSerial(
        type,
        req.body as SerialRequestBody,
        req.user as NonNullable<Request['user']>,
        { scriptorium: createClient, thoth: createThoth }
      );
      return res.status(201).json(request);
    } catch (error) {
      const status = requestErrorStatus(error);
      if (status === 500) {
        logger.error('Failed to record a serial request', {
          label: 'API',
          errorMessage: error.message,
        });
      }
      return next({ status, message: error.message });
    }
  };

export const createMangaRoutes = (
  createClient: () => SerialsClient = createSerialsClient,
  createThoth: () => ThothClient = createThothClient
): Router => {
  const routes = Router();
  routes.use(gate(mangaEnabled, 'Manga'));
  const get = (path: string, label: string, load: Load) =>
    routes.get(path, proxy(label, createClient, load));

  get('/lists', 'manga lists', (client) => client.getMangaLists());
  get('/lists/:slug', 'manga list', async (client, req) => {
    const { page } = parse(PageSchema, req.query);
    const data = await client.getMangaList(String(req.params.slug), page);
    return data && withMediaType(data, 'manga');
  });
  get('/discover', 'manga', async (client, req) =>
    withMediaType(
      await client.discoverManga(parse(MangaDiscoverSchema, req.query)),
      'manga'
    )
  );
  get('/search', 'manga search results', async (client, req) => {
    const { query, page } = parse(SearchSchema, req.query);
    return withMediaType(await client.searchManga(query, page), 'manga');
  });
  get('/genres', 'manga genres', (client, req) =>
    client.getMangaGenres(parse(ContentRatingSchema, req.query))
  );
  // Typeahead and saved-selection lookups for the tag and publisher pickers.
  get('/tags', 'manga tags', (client, req) =>
    client.getMangaTags(parse(MangaTagsSchema, req.query))
  );
  get('/publishers', 'manga publishers', (client, req) =>
    client.getMangaPublishers(parse(PublisherLookupSchema, req.query))
  );
  get('/series/:id', 'manga series', async (client, req) => {
    const id = parse(IdSchema, req.params.id);
    const series = await client.getMangaSeries(id);
    return (
      series && {
        ...series,
        mediaInfo: await serialMediaInfo(MediaType.MANGA, id),
      }
    );
  });
  get('/series/:id/volumes', 'manga volumes', (client, req) =>
    client.getMangaVolumes(parse(IdSchema, req.params.id))
  );
  // Recommendations and related series, as cards (the detail page's sliders).
  get('/series/:id/related', 'related manga', async (client, req) => {
    const data = await client.getMangaRelated(parse(IdSchema, req.params.id));
    return (
      data && {
        recommendations: data.recommendations.map((series) => ({
          ...series,
          mediaType: 'manga' as const,
        })),
        relations: data.relations.map(({ relation, series }) => ({
          relation,
          series: { ...series, mediaType: 'manga' as const },
        })),
      }
    );
  });
  // Sequels, prequels, side stories and spin-offs as one collection (catalog plan §6).
  get('/series/:id/collection', 'manga collection', (client, req) =>
    serialCollection(MediaType.MANGA, parse(IdSchema, req.params.id), client)
  );
  routes.post(
    '/series/:id/collection/request',
    collectionRequestRoute(MediaType.MANGA, createClient, createThoth)
  );
  // Collected Editions (catalog plan §7): none (scriptorium 404/503) is an empty list.
  get('/series/:id/editions', 'manga editions', (client, req) =>
    mangaEditions(client, parse(IdSchema, req.params.id))
  );
  get(
    '/series/:id/editions/:editionId/volumes',
    'manga edition volumes',
    (client, req) =>
      mangaEditionVolumes(
        client,
        parse(IdSchema, req.params.id),
        parse(EditionIdSchema, req.params.editionId)
      )
  );
  routes.post(
    '/request',
    requestRoute(MediaType.MANGA, createClient, createThoth)
  );
  routes.get('/thoth-options', thothOptionsRoute(createThoth));
  return routes;
};

export const createComicRoutes = (
  createClient: () => SerialsClient = createSerialsClient,
  createThoth: () => ThothClient = createThothClient
): Router => {
  const routes = Router();
  routes.use(gate(comicsEnabled, 'Comics'));
  const get = (path: string, label: string, load: Load) =>
    routes.get(path, proxy(label, createClient, load));

  get('/lists', 'comic lists', (client) => client.getComicLists());
  get('/lists/:slug', 'comic list', async (client, req) => {
    const { page } = parse(PageSchema, req.query);
    const data = await client.getComicList(String(req.params.slug), page);
    // A list entry is a series card with the issues that came out: flatten so grids render the series. Metron series
    // have no cover, so the card shows the newest issue's.
    return (
      data && {
        ...data,
        results: data.results.map((entry) => ({
          ...entry.series,
          id: entry.series.cvId,
          image:
            entry.series.image ??
            entry.issues.findLast((issue) => issue.image)?.image ??
            null,
          newIssues: entry.issues,
          mediaType: 'comic' as const,
        })),
      }
    );
  });
  get('/discover', 'comics', async (client, req) =>
    withMediaType(
      await client.discoverComics(parse(ComicDiscoverSchema, req.query)),
      'comic'
    )
  );
  get('/publishers', 'comic publishers', (client, req) => {
    const { q, ids, limit } = parse(PublisherLookupSchema, req.query);
    return client.getComicPublishers({ q, ids, limit });
  });
  get('/imprints', 'comic imprints', (client, req) =>
    client.getComicImprints(parse(ImprintsSchema, req.query))
  );
  get('/genres', 'comic genres', (client) => client.getComicGenres());
  get('/search', 'comic search results', async (client, req) => {
    const { query, page } = parse(SearchSchema, req.query);
    return withMediaType(await client.searchComics(query, page), 'comic');
  });
  get('/series/:id', 'comic series', async (client, req) => {
    const id = parse(IdSchema, req.params.id);
    const series = await client.getComicSeries(id);
    return (
      series && {
        ...series,
        mediaInfo: await serialMediaInfo(MediaType.COMIC, id),
      }
    );
  });
  // Trades' reprint lists (`/v1/comics/trades/…`) are left out on purpose: a cold one takes ~25 s at scriptorium.
  get('/series/:id/issues', 'comic issues', (client, req) =>
    client.getComicIssues(parse(IdSchema, req.params.id))
  );
  get('/series/:id/related', 'related comics', async (client, req) => {
    const data = await client.getComicRelated(parse(IdSchema, req.params.id));
    return (
      data && {
        ...withMediaType(data, 'comic'),
        fromCreators: withMediaType(
          { results: data.fromCreators ?? [] },
          'comic'
        ).results,
        creators: data.creators ?? [],
      }
    );
  });
  // A title's relaunches and volumes as one collection (catalog plan §6).
  get('/series/:id/collection', 'comic collection', (client, req) =>
    serialCollection(MediaType.COMIC, parse(IdSchema, req.params.id), client)
  );
  routes.post(
    '/series/:id/collection/request',
    collectionRequestRoute(MediaType.COMIC, createClient, createThoth)
  );
  // Collected Editions (catalog plan §7): trades, hardcovers, omnibuses, compendiums; none is an empty list.
  get('/series/:id/editions', 'comic editions', (client, req) =>
    comicEditions(client, parse(IdSchema, req.params.id))
  );
  routes.post(
    '/request',
    requestRoute(MediaType.COMIC, createClient, createThoth)
  );
  routes.get('/thoth-options', thothOptionsRoute(createThoth));
  return routes;
};

export const mangaRoutes = createMangaRoutes();
export const comicRoutes = createComicRoutes();
