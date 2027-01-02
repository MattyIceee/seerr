import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';

import { ScriptoriumError } from '@server/books/api/scriptorium';
import { getSettings } from '@server/lib/settings';
import type {
  ComicListEntry,
  MangaSummary,
  SerialsClient,
} from '@server/serials/api/scriptorium';
import {
  onePieceEditions,
  onePieceOmnibusVolumes,
  walkingDeadEditions,
} from '@server/serials/test/editionFixtures';
import express from 'express';
import request from 'supertest';
import { createComicRoutes, createMangaRoutes } from './browse';

const ONE_PIECE: MangaSummary = {
  id: 377,
  title: 'One Piece',
  nativeTitle: 'ワンピース',
  format: 'manga',
  status: 'releasing',
  year: 1997,
  authors: ['Oda Eiichiro'],
  cover: null,
  licensedEn: true,
};

const ABSOLUTE_BATMAN: ComicListEntry = {
  series: {
    cvId: 160294,
    metronId: 8477,
    name: 'Absolute Batman',
    displayName: 'Absolute Batman (2024)',
    yearBegan: 2024,
    seriesType: 'single_issue',
    publisher: 'DC Comics',
    image: null,
  },
  issues: [
    {
      metronIssueId: 1,
      number: '14',
      storeDate: '2026-12-30',
      image: 'https://static.metron.cloud/media/issue/absolute-batman-14.jpg',
    },
  ],
};

const settings = getSettings();
const original = {
  serials: structuredClone(settings.serials),
  books: structuredClone(settings.books),
};
let calls: { method: string; args: unknown[] }[];
let failure: Error | undefined;
let comicEditionsAnswer: ReturnType<typeof walkingDeadEditions> | null;

const page = <T>(results: T[]) => ({
  page: 1,
  totalPages: 1,
  totalResults: results.length,
  results,
});

const record =
  <T>(method: string, value: T) =>
  async (...args: unknown[]): Promise<T> => {
    calls.push({ method, args });
    if (failure) {
      throw failure;
    }
    return structuredClone(value);
  };

const client: SerialsClient = {
  getMangaLists: record('getMangaLists', []),
  getMangaList: record('getMangaList', {
    ...page([ONE_PIECE]),
    list: {
      slug: 'anilist-trending-manga',
      name: 'Trending Manga',
      media: 'manga' as const,
      kind: 'trending',
      source: 'anilist',
    },
  }),
  discoverManga: record('discoverManga', page([ONE_PIECE])),
  searchManga: record('searchManga', page([ONE_PIECE])),
  getMangaGenres: record('getMangaGenres', [{ id: 39, name: 'Action' }]),
  getMangaTags: record('getMangaTags', [{ id: 30, name: 'Sports' }]),
  getMangaPublishers: record('getMangaPublishers', [
    { id: 7, name: 'VIZ Media', medium: 'both' as const, seriesCount: 999 },
  ]),
  getMangaSeries: record('getMangaSeries', null),
  getMangaVolumes: record('getMangaVolumes', {
    mode: 'volumes' as const,
    volumes: [{ volume: 1, chapters: [1, 8] as [number, number] }],
    loose: { from: 1191, to: 1202 },
  }),
  getComicLists: record('getComicLists', []),
  getComicList: record('getComicList', {
    ...page([ABSOLUTE_BATMAN]),
    list: {
      slug: 'metron-new-this-week',
      name: 'New This Week',
      media: 'comic' as const,
      kind: 'new',
      source: 'metron',
    },
  }),
  discoverComics: record('discoverComics', page([ABSOLUTE_BATMAN.series])),
  getComicPublishers: record('getComicPublishers', [
    { id: 2, name: 'DC Comics', seriesCount: 2000 },
  ]),
  getComicImprints: record('getComicImprints', [
    { name: 'Vertigo', publisherId: 2, seriesCount: 300 },
  ]),
  getComicGenres: record('getComicGenres', [
    { id: 10, name: 'Super-Hero', seriesCount: 5000, image: null },
  ]),
  searchComics: record('searchComics', page([ABSOLUTE_BATMAN.series])),
  getComicSeries: record('getComicSeries', {
    ...ABSOLUTE_BATMAN.series,
    status: 'ongoing',
  }),
  getComicIssues: record('getComicIssues', { issues: [] }),
  getMangaRelated: record('getMangaRelated', {
    recommendations: [ONE_PIECE],
    relations: [{ relation: 'spin_off', series: ONE_PIECE }],
  }),
  getMangaCollection: record('getMangaCollection', null),
  getComicCollection: record('getComicCollection', null),
  getMangaEditions: record('getMangaEditions', onePieceEditions()),
  getMangaEditionVolumes: record(
    'getMangaEditionVolumes',
    onePieceOmnibusVolumes()
  ),
  getComicEditions: async (...args: unknown[]) => {
    calls.push({ method: 'getComicEditions', args });
    if (failure) {
      throw failure;
    }
    return structuredClone(comicEditionsAnswer);
  },
  getComicRelated: record('getComicRelated', {
    results: [ABSOLUTE_BATMAN.series],
    fromCreators: [ABSOLUTE_BATMAN.series],
    creators: ['Scott Snyder'],
  }),
};

const app = express();
app.use(
  '/api/v1/manga',
  createMangaRoutes(() => client)
);
app.use(
  '/api/v1/comics',
  createComicRoutes(() => client)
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

beforeEach(() => {
  settings.serials = {
    ...structuredClone(original.serials),
    mangaEnabled: true,
    comicsEnabled: true,
  };
  settings.books = {
    ...structuredClone(original.books),
    scriptorium: { url: 'http://scriptorium.test', apiKey: 'test-key' },
  };
  delete process.env.MANGA_FORCE_DISABLED;
  calls = [];
  failure = undefined;
  comicEditionsAnswer = walkingDeadEditions();
});

afterEach(() => {
  settings.serials = structuredClone(original.serials);
  settings.books = structuredClone(original.books);
  delete process.env.MANGA_FORCE_DISABLED;
});

describe('manga and comics browse routes', () => {
  it('labels list, discover and search cards with their media type', async () => {
    const list = await request(app).get(
      '/api/v1/manga/lists/anilist-trending-manga?page=2'
    );
    assert.equal(list.status, 200);
    assert.equal(list.body.results[0].mediaType, 'manga');
    assert.deepEqual(calls[0], {
      method: 'getMangaList',
      args: ['anilist-trending-manga', 2],
    });

    const search = await request(app).get('/api/v1/comics/search?query=batman');
    assert.equal(search.status, 200);
    assert.equal(search.body.results[0].mediaType, 'comic');
    assert.equal(search.body.results[0].cvId, 160294);
  });

  it('labels related manga and comics as cards', async () => {
    const manga = await request(app).get('/api/v1/manga/series/377/related');
    assert.equal(manga.status, 200);
    assert.equal(manga.body.recommendations[0].mediaType, 'manga');
    assert.equal(manga.body.relations[0].relation, 'spin_off');
    assert.equal(manga.body.relations[0].series.mediaType, 'manga');

    const comics = await request(app).get(
      '/api/v1/comics/series/160294/related'
    );
    assert.equal(comics.status, 200);
    assert.equal(comics.body.results[0].mediaType, 'comic');
    assert.equal(comics.body.results[0].id, 160294);
    assert.equal(comics.body.fromCreators[0].mediaType, 'comic');
    assert.equal(comics.body.fromCreators[0].id, 160294);
    assert.deepEqual(comics.body.creators, ['Scott Snyder']);
  });

  it('flattens comic list entries into series cards with their new issues', async () => {
    const response = await request(app).get(
      '/api/v1/comics/lists/metron-new-this-week'
    );
    assert.equal(response.status, 200);
    const [card] = response.body.results;
    assert.equal(card.displayName, 'Absolute Batman (2024)');
    assert.equal(card.mediaType, 'comic');
    assert.equal(card.newIssues[0].number, '14');
    assert.equal(
      card.image,
      'https://static.metron.cloud/media/issue/absolute-batman-14.jpg',
      'a series without a cover shows its newest issue'
    );
  });

  it('passes discover filters through and rejects invalid ones', async () => {
    const ok = await request(app).get(
      '/api/v1/manga/discover?genre=39&status=releasing&sort=rating&page=3'
    );
    assert.equal(ok.status, 200);
    assert.deepEqual(calls[0].args[0], {
      page: 3,
      genre: '39',
      status: 'releasing',
      sort: 'rating',
    });
    const bad = await request(app).get('/api/v1/manga/discover?sort=random');
    assert.equal(bad.status, 400);

    calls = [];
    const manga = await request(app).get(
      '/api/v1/manga/discover?tag=30,39&excludeTag=41&contentRating=safe,erotica&licensedEn=true&printOnly=true&animeExists=true&ratingCountMin=100&volumesMin=1&volumesMax=10&publisher=7&sort=rising'
    );
    assert.equal(manga.status, 200);
    assert.deepEqual(calls[0].args[0], {
      page: 1,
      tag: '30,39',
      excludeTag: '41',
      contentRating: 'safe,erotica',
      licensedEn: 'true',
      printOnly: 'true',
      animeExists: 'true',
      ratingCountMin: 100,
      volumesMin: 1,
      volumesMax: 10,
      publisher: '7',
      sort: 'rising',
    });
    const badFlag = await request(app).get(
      '/api/v1/manga/discover?printOnly=yes'
    );
    assert.equal(badFlag.status, 400);

    calls = [];
    const comics = await request(app).get(
      '/api/v1/comics/discover?publisherId=2&imprint=Vertigo&status=ongoing&yearFrom=1990&yearTo=2000&issuesMin=5&issuesMax=100&genre=10&activeWithin=30&seriesType=single_issue,limited_series&sort=recent'
    );
    assert.equal(comics.status, 200);
    assert.deepEqual(calls[0].args[0], {
      page: 1,
      publisherId: '2',
      imprint: 'Vertigo',
      status: 'ongoing',
      yearFrom: 1990,
      yearTo: 2000,
      issuesMin: 5,
      issuesMax: 100,
      genre: '10',
      activeWithin: 30,
      seriesType: 'single_issue,limited_series',
      sort: 'recent',
    });
    const badSort = await request(app).get(
      '/api/v1/comics/discover?sort=rating'
    );
    assert.equal(badSort.status, 400);
    const badSearch = await request(app).get('/api/v1/manga/search?query=%20');
    assert.equal(badSearch.status, 400);
  });

  it('proxies the genre, tag, publisher and imprint lookups', async () => {
    const genres = await request(app).get(
      '/api/v1/manga/genres?contentRating=safe,suggestive,erotica'
    );
    assert.equal(genres.status, 200);
    assert.deepEqual(calls.at(-1), {
      method: 'getMangaGenres',
      args: [{ contentRating: 'safe,suggestive,erotica' }],
    });
    const tags = await request(app).get('/api/v1/manga/tags?q=spo&limit=20');
    assert.equal(tags.status, 200);
    assert.deepEqual(calls.at(-1)?.args[0], { q: 'spo', limit: 20 });
    const publishers = await request(app).get('/api/v1/manga/publishers?ids=7');
    assert.equal(publishers.body[0].name, 'VIZ Media');
    assert.deepEqual(calls.at(-1)?.args[0], { ids: '7' });

    const comicPublishers = await request(app).get(
      '/api/v1/comics/publishers?q=dc'
    );
    assert.equal(comicPublishers.body[0].id, 2);
    const imprints = await request(app).get(
      '/api/v1/comics/imprints?publisher=2'
    );
    assert.equal(imprints.body[0].name, 'Vertigo');
    assert.deepEqual(calls.at(-1)?.args[0], { publisher: '2' });
    const comicGenres = await request(app).get('/api/v1/comics/genres');
    assert.equal(comicGenres.body[0].name, 'Super-Hero');
  });

  it('maps missing series to 404, scriptorium 400s to 400 and failures to 500', async () => {
    assert.equal(
      (await request(app).get('/api/v1/manga/series/1')).status,
      404
    );
    assert.equal(
      (await request(app).get('/api/v1/manga/series/x')).status,
      400
    );
    failure = new ScriptoriumError(400, 'invalid genre');
    assert.equal(
      (await request(app).get('/api/v1/manga/discover')).status,
      400
    );
    failure = new ScriptoriumError(503, 'upstream down');
    assert.equal((await request(app).get('/api/v1/comics/lists')).status, 500);
  });

  it('answers 404 for a series outside any collection, or without the local catalog', async () => {
    assert.equal(
      (await request(app).get('/api/v1/manga/series/377/collection')).status,
      404
    );
    assert.deepEqual(calls[0], { method: 'getMangaCollection', args: [377] });
    failure = new ScriptoriumError(503, 'no catalog');
    assert.equal(
      (await request(app).get('/api/v1/comics/series/2127/collection')).status,
      404
    );
    assert.equal(
      (await request(app).get('/api/v1/comics/series/x/collection')).status,
      400
    );
  });

  it('lists comic editions from GCD and Metron, contents unknown included', async () => {
    const response = await request(app).get(
      '/api/v1/comics/series/18166/editions'
    );
    assert.equal(response.status, 200);
    assert.deepEqual(calls[0], { method: 'getComicEditions', args: [18166] });
    const [tpb, compendium] = response.body.editions;
    assert.equal(tpb.source, 'gcd');
    assert.equal(compendium.source, 'metron');
    assert.equal(compendium.sourceId, 'metron-3902');
    assert.deepEqual(
      tpb.volumes.map((volume: { number: string; contentsKnown: boolean }) => [
        volume.number,
        volume.contentsKnown,
      ]),
      [
        ['1', true],
        ['2', true],
        ['19', false],
      ]
    );
  });

  it('fills in per-edition source and contentsKnown for an older scriptorium', async () => {
    const old = walkingDeadEditions();
    for (const edition of old.editions) {
      delete edition.source;
      for (const volume of edition.volumes) {
        delete volume.contentsKnown;
      }
    }
    comicEditionsAnswer = old;
    const response = await request(app).get(
      '/api/v1/comics/series/18166/editions'
    );
    assert.equal(response.status, 200);
    assert.equal(response.body.editions[1].source, 'gcd');
    assert.equal(response.body.editions[0].volumes[0].contentsKnown, true);
    assert.equal(response.body.editions[0].volumes[2].contentsKnown, false);
  });

  it('answers an empty edition list when scriptorium has none or no catalog', async () => {
    comicEditionsAnswer = null;
    const missing = await request(app).get(
      '/api/v1/comics/series/18166/editions'
    );
    assert.equal(missing.status, 200);
    assert.deepEqual(missing.body.editions, []);

    failure = new ScriptoriumError(503, 'no catalog');
    const comic = await request(app).get(
      '/api/v1/comics/series/18166/editions'
    );
    assert.equal(comic.status, 200);
    assert.deepEqual(comic.body.editions, []);
    const manga = await request(app).get('/api/v1/manga/series/377/editions');
    assert.equal(manga.status, 200);
    assert.deepEqual(manga.body, { mbId: 377, editions: [], credits: [] });
    const volumes = await request(app).get(
      '/api/v1/manga/series/377/editions/c-omnibus/volumes'
    );
    assert.equal(volumes.status, 200);
    assert.deepEqual(volumes.body.volumes, []);

    failure = new ScriptoriumError(500, 'broken');
    assert.equal(
      (await request(app).get('/api/v1/comics/series/18166/editions')).status,
      500
    );
  });

  it("lists manga editions and loads one edition's volumes", async () => {
    const editions = await request(app).get(
      '/api/v1/manga/series/377/editions'
    );
    assert.equal(editions.status, 200);
    assert.deepEqual(
      editions.body.editions.map(
        (edition: { kind: string; unitCount: number }) => [
          edition.kind,
          edition.unitCount,
        ]
      ),
      [
        ['standard', 114],
        ['omnibus', 37],
        ['box_set', 5],
      ]
    );
    const volumes = await request(app).get(
      '/api/v1/manga/series/377/editions/c-omnibus/volumes'
    );
    assert.equal(volumes.status, 200);
    assert.equal(volumes.body.volumes[1].subtitle, 'East Blue 4-5-6');
    assert.deepEqual(calls.at(-1), {
      method: 'getMangaEditionVolumes',
      args: [377, 'c-omnibus'],
    });
    assert.equal(
      (
        await request(app).get(
          '/api/v1/manga/series/377/editions/a%20b%3B/volumes'
        )
      ).status,
      400
    );
    assert.equal(
      (await request(app).get('/api/v1/manga/series/0/editions')).status,
      400
    );
  });

  it('answers 404 while a section is off, forced off or without scriptorium', async () => {
    settings.serials = { ...settings.serials, mangaEnabled: false };
    assert.equal((await request(app).get('/api/v1/manga/lists')).status, 404);
    assert.equal((await request(app).get('/api/v1/comics/lists')).status, 200);
    settings.serials = { ...settings.serials, mangaEnabled: true };
    process.env.MANGA_FORCE_DISABLED = 'true';
    assert.equal((await request(app).get('/api/v1/manga/lists')).status, 404);
    delete process.env.MANGA_FORCE_DISABLED;
    settings.books = {
      ...settings.books,
      scriptorium: { url: '', apiKey: '' },
    };
    assert.equal((await request(app).get('/api/v1/comics/lists')).status, 404);
    assert.equal(calls.length, 1);
  });
});
