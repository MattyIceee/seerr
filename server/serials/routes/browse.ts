import { ScriptoriumError } from '@server/books/api/scriptorium';
import logger from '@server/logger';
import {
  createSerialsClient,
  type SerialsClient,
} from '@server/serials/api/scriptorium';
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

const MangaDiscoverSchema = PageSchema.extend({
  format: z.string().optional(),
  genre: z.string().optional(),
  status: z.string().optional(),
  yearFrom: z.coerce.number().int().optional(),
  yearTo: z.coerce.number().int().optional(),
  ratingMin: z.coerce.number().int().min(0).max(100).optional(),
  sort: z.enum(['popular', 'rating', 'newest', 'updated']).optional(),
});

const ComicDiscoverSchema = PageSchema.extend({
  publisher: z.string().trim().max(200).optional(),
  year: z.coerce.number().int().optional(),
  seriesType: z.string().optional(),
});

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

export const createMangaRoutes = (
  createClient: () => SerialsClient = createSerialsClient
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
  get('/genres', 'manga genres', (client) => client.getMangaGenres());
  get('/series/:id', 'manga series', (client, req) =>
    client.getMangaSeries(parse(IdSchema, req.params.id))
  );
  get('/series/:id/volumes', 'manga volumes', (client, req) =>
    client.getMangaVolumes(parse(IdSchema, req.params.id))
  );
  return routes;
};

export const createComicRoutes = (
  createClient: () => SerialsClient = createSerialsClient
): Router => {
  const routes = Router();
  routes.use(gate(comicsEnabled, 'Comics'));
  const get = (path: string, label: string, load: Load) =>
    routes.get(path, proxy(label, createClient, load));

  get('/lists', 'comic lists', (client) => client.getComicLists());
  get('/lists/:slug', 'comic list', async (client, req) => {
    const { page } = parse(PageSchema, req.query);
    const data = await client.getComicList(String(req.params.slug), page);
    // A list entry is a series card with the issues that came out: flatten so grids render the series.
    return (
      data && {
        ...data,
        results: data.results.map((entry) => ({
          ...entry.series,
          id: entry.series.cvId,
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
  get('/search', 'comic search results', async (client, req) => {
    const { query, page } = parse(SearchSchema, req.query);
    return withMediaType(await client.searchComics(query, page), 'comic');
  });
  get('/series/:id', 'comic series', (client, req) =>
    client.getComicSeries(parse(IdSchema, req.params.id))
  );
  // Trades' reprint lists (`/v1/comics/trades/…`) are left out on purpose: a cold one takes ~25 s at scriptorium.
  get('/series/:id/issues', 'comic issues', (client, req) =>
    client.getComicIssues(parse(IdSchema, req.params.id))
  );
  return routes;
};

export const mangaRoutes = createMangaRoutes();
export const comicRoutes = createComicRoutes();
