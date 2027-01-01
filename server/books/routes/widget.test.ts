import assert from 'node:assert/strict';
import path from 'node:path';
import { afterEach, before, beforeEach, describe, it, mock } from 'node:test';

import type TheMovieDb from '@server/api/themoviedb';
import type { ScriptoriumBookSummary } from '@server/books/api/scriptorium';
import {
  getWidgetRequests,
  type WidgetBookClient,
  type WidgetRequest,
  type WidgetSerialsClient,
  type WidgetTmdbClient,
} from '@server/books/lib/widgetRequests';
import {
  MediaRequestStatus,
  MediaStatus,
  MediaType,
} from '@server/constants/media';
import { getRepository } from '@server/datasource';
import Media from '@server/entity/Media';
import { MediaRequest } from '@server/entity/MediaRequest';
import { User } from '@server/entity/User';
import EditionRequest from '@server/entity/books/EditionRequest';
import { getSettings } from '@server/lib/settings';
import { checkUser, isAuthenticated } from '@server/middleware/auth';
import authRoutes from '@server/routes/auth';
import requestRoutes from '@server/routes/request';
import { setupTestDb } from '@server/test/db';
import cookieParser from 'cookie-parser';
import type { Express } from 'express';
import express from 'express';
import * as OpenApiValidator from 'express-openapi-validator';
import session from 'express-session';
import request from 'supertest';
import { createWidgetRoutes } from './widget';

setupTestDb();

// Seeding a request would otherwise ask TMDB for its notification.
mock.method(MediaRequest, 'sendNotification', async () => undefined);

const API_KEY = 'widget-test-key';
const BOOK_ID = 777;

let booksBatchCalls: number[][] = [];
let bookFailure = false;

const bookClient = (): WidgetBookClient => ({
  getBooksBatch: async (ids) => {
    booksBatchCalls.push(ids);
    if (bookFailure) {
      throw new Error('scriptorium is down');
    }
    return ids.map(
      (id): ScriptoriumBookSummary => ({
        id,
        title: 'The Name of the Wind',
        authors: [{ id: 1, name: 'Patrick Rothfuss' }],
        releaseYear: 2007,
        coverUrl: 'https://assets.example.invalid/cover.jpg',
        usersCount: 1,
        hasAudiobook: true,
        hasEbook: true,
        series: [],
      })
    );
  },
});

const tmdb = {
  getMovie: async () => ({
    title: 'Heat',
    release_date: '1995-12-15',
    poster_path: '/heat.jpg',
    backdrop_path: null,
  }),
  getTvShow: async () => {
    throw new Error('TMDB is down');
  },
} as unknown as TheMovieDb as WidgetTmdbClient;

const serialsClient = (): WidgetSerialsClient => ({
  getMangaSeries: async (id) =>
    ({
      id,
      title: 'One Piece',
      authors: ['Eiichiro Oda'],
      year: 1997,
      format: 'manga',
      status: 'releasing',
      licensedEn: true,
      cover: { large: 'https://assets.example.invalid/one-piece.jpg' },
      bannerImage: 'https://assets.example.invalid/banner.jpg',
    }) as Awaited<ReturnType<WidgetSerialsClient['getMangaSeries']>>,
  getComicSeries: async (cvId) =>
    ({
      cvId,
      name: 'Absolute Batman',
      displayName: 'Absolute Batman (2024)',
      yearBegan: 2024,
      publisher: 'DC Comics',
      image: 'https://assets.example.invalid/batman.jpg',
    }) as Awaited<ReturnType<WidgetSerialsClient['getComicSeries']>>,
});

/** The validator as `server/index.ts` sets it up: it can change the query. */
const createApp = (): Express => {
  const app = express();
  app.use(cookieParser());
  app.use(express.json());
  app.use(session({ secret: 'test', resave: false, saveUninitialized: false }));
  app.use(
    OpenApiValidator.middleware({
      apiSpec: path.join(__dirname, '../../../seerr-api.yml'),
      validateRequests: true,
    })
  );
  app.use(checkUser);
  app.use('/api/v1/auth', authRoutes);
  app.use('/api/v1/request', isAuthenticated(), requestRoutes);
  app.use(
    '/api/v1/widget',
    isAuthenticated(),
    createWidgetRoutes((user, options) =>
      getWidgetRequests(user, options, tmdb, bookClient, serialsClient)
    )
  );
  app.use(
    (
      err: { status?: number; message?: string },
      _req: express.Request,
      res: express.Response,
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      _next: express.NextFunction
    ) => {
      res.status(err.status ?? 500).json({ message: err.message });
    }
  );
  return app;
};

let app: Express;

const withKey = (url: string) =>
  request(app).get(`/api/v1${url}`).set('X-Api-Key', API_KEY);

const login = async (email: string) => {
  const agent = request.agent(app);
  const res = await agent
    .post('/api/v1/auth/local')
    .send({ email, password: 'test1234' });
  assert.strictEqual(res.status, 200);
  return agent;
};

const seed = async (
  type: MediaType,
  status = MediaRequestStatus.PENDING,
  email = 'demo@seerr.dev'
) => {
  const requestedBy = await getRepository(User).findOneOrFail({
    where: { email },
  });
  const media = await getRepository(Media).save(
    new Media({
      mediaType: type,
      ...(type === MediaType.BOOK
        ? { hardcoverId: BOOK_ID }
        : { tmdbId: type === MediaType.MOVIE ? 949 : 1396 }),
      status: MediaStatus.PENDING,
    })
  );
  const created = await getRepository(MediaRequest).save(
    new MediaRequest({ type, status, media, requestedBy, is4k: false })
  );

  if (type === MediaType.BOOK) {
    await getRepository(EditionRequest).save(
      new EditionRequest({
        request: created,
        format: 'audiobook',
        hardcoverEditionId: 101,
        status,
      })
    );
  }

  return created;
};

const typesOf = (body: { results: { type: string }[] }) =>
  body.results.map((result) => result.type).sort();

const saved = { apiKey: '', enabled: false, applicationUrl: '', local: true };

before(() => {
  app = createApp();
});

beforeEach(() => {
  const settings = getSettings();
  saved.apiKey = settings.main.apiKey;
  saved.applicationUrl = settings.main.applicationUrl;
  saved.local = settings.main.localLogin;
  saved.enabled = settings.books.enabled;
  settings.main.apiKey = API_KEY;
  settings.main.applicationUrl = 'https://seerr.example.invalid/';
  settings.main.localLogin = true;
  settings.books.enabled = true;
  booksBatchCalls = [];
  bookFailure = false;
});

afterEach(() => {
  const settings = getSettings();
  settings.main.apiKey = saved.apiKey;
  settings.main.applicationUrl = saved.applicationUrl;
  settings.main.localLogin = saved.local;
  settings.books.enabled = saved.enabled;
});

describe('books for apps that use the API key', () => {
  beforeEach(async () => {
    await seed(MediaType.MOVIE);
    await seed(MediaType.TV, MediaRequestStatus.APPROVED);
    await seed(MediaType.BOOK);
  });

  it('hides books from the list unless they are asked for', async () => {
    const list = await withKey('/request?take=20&filter=all&sort=modified');
    assert.strictEqual(list.status, 200);
    assert.deepStrictEqual(typesOf(list.body), ['movie', 'tv']);
    assert.strictEqual(list.body.pageInfo.results, 2);

    const pending = await withKey('/request?take=20&filter=pending');
    assert.deepStrictEqual(typesOf(pending.body), ['movie']);

    const all = await withKey('/request?mediaType=all');
    assert.deepStrictEqual(typesOf(all.body), ['book', 'movie', 'tv']);

    const books = await withKey('/request?mediaType=book');
    assert.deepStrictEqual(typesOf(books.body), ['book']);
  });

  it('counts what the list shows', async () => {
    for (const query of ['', '?mediaType=all', '?mediaType=book']) {
      const count = await withKey(`/request/count${query}`);
      const list = await withKey(`/request${query}`);
      const pending = await withKey(
        `/request?filter=pending${query.replace('?', '&')}`
      );

      assert.strictEqual(count.status, 200);
      assert.strictEqual(count.body.total, list.body.pageInfo.results, query);
      assert.strictEqual(
        count.body.pending,
        pending.body.pageInfo.results,
        query
      );
    }

    const { body } = await withKey('/request/count');
    assert.deepStrictEqual(
      [body.total, body.movie, body.tv, body.book, body.pending],
      [2, 1, 1, 0, 1]
    );
  });

  it("keeps books in everything Seerr's own UI loads", async () => {
    const agent = await login('admin@seerr.dev');

    // The Recent Requests slider, which sends no mediaType.
    const slider = await agent.get(
      '/api/v1/request?filter=all&take=10&sort=added&skip=0'
    );
    assert.deepStrictEqual(typesOf(slider.body), ['book', 'movie', 'tv']);

    // The Requests page.
    const page = await agent.get(
      '/api/v1/request?take=10&skip=0&filter=pending&mediaType=all&sort=added&sortDirection=desc'
    );
    assert.deepStrictEqual(typesOf(page.body), ['book', 'movie']);

    // The badge in the menu.
    const { body } = await agent.get('/api/v1/request/count');
    assert.deepStrictEqual([body.total, body.book, body.pending], [3, 1, 2]);
  });

  it('still opens a single book request by its id', async () => {
    const book = await getRepository(MediaRequest).findOneOrFail({
      where: { type: MediaType.BOOK },
    });
    const res = await withKey(`/request/${book.id}`);

    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.editionRequests.length, 1);
  });
});

describe('GET /widget/requests', () => {
  const find = (body: { results: WidgetRequest[] }, type: string) =>
    body.results.find((result) => result.type === type) as WidgetRequest;

  it('returns every type with its details, pending ones first', async () => {
    await seed(MediaType.BOOK);
    await seed(MediaType.MOVIE, MediaRequestStatus.COMPLETED);

    const res = await withKey('/widget/requests');

    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(
      res.body.results.map((r: WidgetRequest) => [r.type, r.status]),
      [
        ['book', 'pending'],
        ['movie', 'completed'],
      ]
    );

    const book = find(res.body, 'book');
    assert.strictEqual(book.title, 'The Name of the Wind');
    assert.strictEqual(book.subtitle, 'Patrick Rothfuss');
    assert.strictEqual(book.year, 2007);
    assert.strictEqual(
      book.url,
      `https://seerr.example.invalid/book/${BOOK_ID}`
    );
    assert.deepStrictEqual(book.formats, [
      { format: 'audiobook', status: 'pending', availability: 'unknown' },
    ]);
    assert.ok(book.requestedBy?.displayName);
    assert.deepStrictEqual(Object.keys(book.requestedBy ?? {}).sort(), [
      'avatar',
      'displayName',
      'id',
    ]);

    const movie = find(res.body, 'movie');
    assert.strictEqual(movie.title, 'Heat');
    assert.strictEqual(movie.year, 1995);
    assert.strictEqual(
      movie.posterUrl,
      'https://image.tmdb.org/t/p/w154/heat.jpg'
    );
    assert.strictEqual(movie.backdropUrl, null);
    assert.deepStrictEqual(movie.formats, []);
  });

  it('asks for a book once, however many requests it has', async () => {
    const first = await seed(MediaType.BOOK);
    await getRepository(MediaRequest).save(
      new MediaRequest({
        type: MediaType.BOOK,
        status: MediaRequestStatus.APPROVED,
        media: first.media,
        requestedBy: first.requestedBy,
        is4k: false,
      })
    );

    const res = await withKey('/widget/requests');

    assert.strictEqual(res.body.results.length, 2);
    assert.deepStrictEqual(booksBatchCalls, [[BOOK_ID]]);
  });

  it('lists a request whose details cannot be loaded', async () => {
    await seed(MediaType.TV);
    await seed(MediaType.BOOK);
    bookFailure = true;

    const res = await withKey('/widget/requests');

    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.body.results.length, 2);
    assert.strictEqual(find(res.body, 'tv').title, null);
    assert.strictEqual(find(res.body, 'book').title, null);
  });

  it('filters by type and limits each group', async () => {
    await seed(MediaType.MOVIE);
    await seed(MediaType.BOOK);

    const books = await withKey('/widget/requests?mediaType=book');
    assert.deepStrictEqual(typesOf(books.body), ['book']);
    const one = await withKey('/widget/requests?take=1');
    assert.strictEqual(one.body.results.length, 1);
    assert.strictEqual((await withKey('/widget/requests?take=51')).status, 400);
  });

  it('leaves books out while they are disabled', async () => {
    await seed(MediaType.MOVIE);
    await seed(MediaType.BOOK);
    getSettings().books.enabled = false;

    const res = await withKey('/widget/requests');

    assert.deepStrictEqual(typesOf(res.body), ['movie']);
    assert.deepStrictEqual(booksBatchCalls, []);
  });

  it('lists manga and comic requests with their series details', async () => {
    const settings = getSettings();
    const savedBooks = structuredClone(settings.books);
    const savedSerials = structuredClone(settings.serials);
    settings.books.scriptorium = {
      ...settings.books.scriptorium,
      url: 'http://scriptorium.invalid',
    };
    settings.serials = {
      ...settings.serials,
      mangaEnabled: true,
      comicsEnabled: true,
    };
    await seed(MediaType.MOVIE);
    const requestedBy = await getRepository(User).findOneOrFail({
      where: { email: 'demo@seerr.dev' },
    });
    for (const [type, externalSource] of [
      [MediaType.MANGA, 'mangabaka'],
      [MediaType.COMIC, 'comicvine'],
    ] as const) {
      const media = await getRepository(Media).save(
        new Media({
          mediaType: type,
          externalSource,
          externalId: '377',
          status: MediaStatus.PENDING,
        })
      );
      await getRepository(MediaRequest).save(
        new MediaRequest({
          type,
          status: MediaRequestStatus.PENDING,
          media,
          requestedBy,
          is4k: false,
        })
      );
    }

    const res = await withKey('/widget/requests');
    const byType = Object.fromEntries(
      (res.body.results as WidgetRequest[]).map((row) => [row.type, row])
    );
    assert.deepStrictEqual(typesOf(res.body).sort(), [
      'comic',
      'manga',
      'movie',
    ]);
    assert.equal(byType.manga.title, 'One Piece');
    assert.equal(byType.manga.subtitle, 'Eiichiro Oda');
    assert.equal(
      byType.manga.posterUrl,
      'https://assets.example.invalid/one-piece.jpg'
    );
    assert.equal(byType.manga.url, 'https://seerr.example.invalid/manga/377');
    assert.equal(byType.comic.title, 'Absolute Batman (2024)');
    assert.equal(byType.comic.url, 'https://seerr.example.invalid/comics/377');

    settings.serials = { ...settings.serials, comicsEnabled: false };
    assert.deepStrictEqual(
      typesOf((await withKey('/widget/requests')).body).sort(),
      ['manga', 'movie']
    );
    settings.books = savedBooks;
    settings.serials = savedSerials;
  });

  it('shows a user without the view permission only their own', async () => {
    await seed(MediaType.MOVIE, MediaRequestStatus.PENDING, 'admin@seerr.dev');
    await seed(MediaType.BOOK);

    const agent = await login('demo@seerr.dev');
    const res = await agent.get('/api/v1/widget/requests');

    assert.deepStrictEqual(typesOf(res.body), ['book']);
  });

  it('refuses a caller that is not signed in', async () => {
    const res = await request(app).get('/api/v1/widget/requests');
    assert.strictEqual(res.status, 401);
  });
});
