import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';

import { ScriptoriumError } from '@server/books/api/scriptorium';
import { PermissionExt } from '@server/books/lib/permissionsExt';
import {
  MediaRequestStatus,
  MediaStatus,
  MediaType,
} from '@server/constants/media';
import { getRepository } from '@server/datasource';
import Media from '@server/entity/Media';
import {
  MediaRequest,
  QuotaRestrictedError,
} from '@server/entity/MediaRequest';
import { User } from '@server/entity/User';
import { getSettings } from '@server/lib/settings';
import type {
  ComicCollection,
  MangaCollection,
  MangaSummary,
  SerialsClient,
} from '@server/serials/api/scriptorium';
import type { ThothClient, ThothRequestBody } from '@server/serials/api/thoth';
import {
  isRequestable,
  requestCollection,
  serialCollection,
} from '@server/serials/lib/collection';
import type { SerialDeps } from '@server/serials/lib/dispatch';
import { SerialRequestValidationError } from '@server/serials/lib/serialRequest';
import { setupTestDb } from '@server/test/db';

mock.method(MediaRequest, 'sendNotification', async () => undefined);

const settings = getSettings();
const original = {
  serials: structuredClone(settings.serials),
  books: structuredClone(settings.books),
};

const manga = (id: number, title: string): MangaSummary => ({
  id,
  title,
  format: 'manhwa',
  status: 'completed',
  authors: [],
  licensedEn: true,
});

const SOLO_LEVELING: MangaCollection = {
  name: 'Solo Leveling',
  rootId: 3397,
  overview: 'E-rank hunter.',
  members: [
    {
      position: 1,
      relation: 'root',
      section: 'manga',
      mainLine: true,
      series: manga(3397, 'Solo Leveling'),
    },
    {
      position: 2,
      relation: 'spin_off',
      section: 'manga',
      mainLine: false,
      series: manga(78950, 'Hunter: Origin'),
    },
    {
      position: 3,
      relation: 'sequel',
      section: 'manga',
      mainLine: true,
      series: manga(1252, 'Solo Leveling: Ragnarok'),
    },
  ],
  totalMembers: 3,
  truncated: false,
};

const SPIDER_MAN: ComicCollection = {
  name: 'The Amazing Spider-Man',
  rootCvId: 2127,
  members: [
    {
      position: 1,
      relation: 'root',
      series: {
        cvId: 2127,
        name: 'The Amazing Spider-Man',
        displayName: 'The Amazing Spider-Man (1963)',
        yearBegan: 1963,
      },
    },
    {
      position: 2,
      relation: 'volume',
      series: {
        cvId: 112161,
        name: 'The Amazing Spider-Man',
        displayName: 'The Amazing Spider-Man (2018)',
        yearBegan: 2018,
      },
    },
  ],
  totalMembers: 2,
  truncated: false,
};

let sent: ThothRequestBody[];
let collectionFailure: Error | undefined;

const scriptorium = {
  getMangaCollection: async (id: number) => {
    if (collectionFailure) {
      throw collectionFailure;
    }
    return id === 1 ? null : structuredClone(SOLO_LEVELING);
  },
  getComicCollection: async () => structuredClone(SPIDER_MAN),
  getMangaSeries: async (id: number) => ({ id, title: 'x', format: 'manhwa' }),
  getComicSeries: async (cvId: number) => ({ cvId, displayName: 'x' }),
} as unknown as SerialsClient;

const thoth = {
  getRootFolders: async () => [
    { id: 1, path: '/manga', kind: 'manga' },
    { id: 3, path: '/comics', kind: 'comic' },
  ],
  getProfiles: async () => [
    { id: 11, name: 'Manga', kind: 'manga' },
    { id: 13, name: 'Comics', kind: 'comic' },
  ],
  addRequest: async (body: ThothRequestBody) => {
    sent.push(body);
    return {
      id: 70 + sent.length,
      seriesId: 5,
      externalId: body.externalId,
      kind: 'manga',
      follow: false,
      status: 'wanted',
    };
  },
} as unknown as ThothClient;

const deps: SerialDeps = {
  scriptorium: () => scriptorium,
  thoth: () => thoth,
};

const user = (email: string) => getRepository(User).findOneByOrFail({ email });

/** A pending request on a series, as a user would have made it. */
const pendingRequest = async (externalId: string, requester: User) => {
  const media = await getRepository(Media).save(
    new Media({
      mediaType: MediaType.MANGA,
      externalSource: 'mangabaka',
      externalId,
      status: MediaStatus.UNKNOWN,
    })
  );
  await getRepository(MediaRequest).save(
    new MediaRequest({
      type: MediaType.MANGA,
      media,
      requestedBy: requester,
      status: MediaRequestStatus.PENDING,
      is4k: false,
    })
  );
};

setupTestDb();

beforeEach(() => {
  settings.serials = {
    ...structuredClone(original.serials),
    mangaEnabled: true,
    comicsEnabled: true,
    thoth: { url: 'http://thoth.test', apiKey: 'key' },
  };
  settings.books = {
    ...structuredClone(original.books),
    scriptorium: { url: 'http://scriptorium.test', apiKey: 'key' },
  };
  sent = [];
  collectionFailure = undefined;
});

afterEach(() => {
  settings.serials = structuredClone(original.serials);
  settings.books = structuredClone(original.books);
});

describe('serial collections', () => {
  it('labels members as cards with their Seerr status', async () => {
    await pendingRequest('1252', await user('admin@seerr.dev'));
    const collection = await serialCollection(
      MediaType.MANGA,
      78950,
      scriptorium
    );
    assert.ok(collection);
    assert.equal(collection.rootId, 3397);
    assert.deepEqual(
      collection.members.map((member) => [
        member.series.id,
        member.series.mediaType,
        isRequestable(member.mediaInfo),
        member.section,
        member.mainLine,
      ]),
      [
        [3397, 'manga', true, 'manga', true],
        [78950, 'manga', true, 'manga', false],
        [1252, 'manga', false, 'manga', true],
      ]
    );

    const comics = await serialCollection(MediaType.COMIC, 112161, scriptorium);
    assert.ok(comics);
    assert.equal(comics.rootId, 2127);
    assert.equal(comics.members[1].series.id, 112161);
    assert.equal(comics.members[1].series.mediaType, 'comic');
  });

  it('has no collection for a lone series or without the local catalog', async () => {
    assert.equal(await serialCollection(MediaType.MANGA, 1, scriptorium), null);
    collectionFailure = new ScriptoriumError(503, 'no catalog');
    assert.equal(
      await serialCollection(MediaType.MANGA, 3397, scriptorium),
      null
    );
  });

  it('requests every member not yet requested, one whole-series request each', async () => {
    const admin = await user('admin@seerr.dev');
    await pendingRequest('1252', admin);
    const result = await requestCollection(
      MediaType.MANGA,
      3397,
      {},
      admin,
      deps
    );
    assert.deepEqual(result, { requested: [3397, 78950], failed: [] });
    assert.deepEqual(
      sent.map((body) => [body.externalId, body.fromUnit, body.toUnit]),
      [
        ['3397', null, null],
        ['78950', null, null],
      ]
    );
    await assert.rejects(
      requestCollection(MediaType.MANGA, 3397, {}, admin, deps),
      SerialRequestValidationError,
      'nothing left once every member is requested'
    );
  });

  it('requests only the chosen members, and nothing over quota', async () => {
    const demo = await user('demo@seerr.dev');
    demo.permissionsExt = PermissionExt.REQUEST_COMIC;
    demo.bookQuotaLimit = 1;
    await getRepository(User).save(demo);

    await assert.rejects(
      requestCollection(MediaType.COMIC, 2127, {}, demo, deps),
      QuotaRestrictedError
    );
    assert.equal(await getRepository(MediaRequest).count(), 0);

    const result = await requestCollection(
      MediaType.COMIC,
      2127,
      { seriesIds: [112161] },
      demo,
      deps
    );
    assert.deepEqual(result, { requested: [112161], failed: [] });
    await assert.rejects(
      requestCollection(MediaType.COMIC, 2127, { seriesIds: [-1] }, demo, deps),
      SerialRequestValidationError
    );
  });
});
