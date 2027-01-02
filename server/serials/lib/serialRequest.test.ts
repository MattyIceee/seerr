import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';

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
  RequestPermissionError,
} from '@server/entity/MediaRequest';
import { User } from '@server/entity/User';
import SerialRequest from '@server/entity/serials/SerialRequest';
import { Notification } from '@server/lib/notifications';
import { getSettings } from '@server/lib/settings';
import type { SerialsClient } from '@server/serials/api/scriptorium';
import type {
  ThothClient,
  ThothRequestBody,
  ThothRequestStatus,
} from '@server/serials/api/thoth';
import {
  syncSerialRequests,
  type SerialDeps,
} from '@server/serials/lib/dispatch';
import {
  attachSerialRequests,
  serialMediaInfo,
} from '@server/serials/lib/mediaInfo';
import {
  SerialRequestValidationError,
  SerialsDisabledError,
  ThothNotConfiguredError,
  requestSerial,
} from '@server/serials/lib/serialRequest';
import { setupTestDb } from '@server/test/db';

const sendNotificationMock = mock.method(
  MediaRequest,
  'sendNotification',
  async () => undefined
);
const notified = () =>
  sendNotificationMock.mock.calls.map((call) => call.arguments[2]);

const settings = getSettings();
const original = {
  serials: structuredClone(settings.serials),
  books: structuredClone(settings.books),
};

let sent: ThothRequestBody[];
let thothStatus: ThothRequestStatus;
let thothFailure: Error | undefined;
let mangaFormat: string;

const thoth: ThothClient = {
  getSystemStatus: async () => ({ version: '0.1.0', healthy: true }),
  getRootFolders: async () => [
    { id: 1, path: '/manga', kind: 'manga' },
    { id: 2, path: '/novels', kind: 'novel' },
    { id: 3, path: '/comics', kind: 'comic' },
    { id: 4, path: '/manga-colour', kind: 'manga' },
  ],
  getProfiles: async () => [
    { id: 11, name: 'Manga', kind: 'manga' },
    { id: 12, name: 'Novels', kind: 'novel' },
    { id: 13, name: 'Comics', kind: 'comic' },
    { id: 14, name: 'Manga (colour)', kind: 'manga' },
  ],
  addRequest: async (body) => {
    if (thothFailure) {
      throw thothFailure;
    }
    sent.push(body);
    return {
      id: 70 + sent.length,
      seriesId: 5,
      externalId: body.externalId,
      kind: 'manga',
      follow: !!body.followFuture,
      status: 'wanted',
    };
  },
  getRequest: async (id) => ({
    id,
    seriesId: 5,
    externalId: '377',
    kind: 'manga',
    follow: true,
    status: thothStatus,
  }),
};

const scriptorium = {
  getMangaSeries: async (id: number) =>
    id === 404 ? null : { id, title: 'One Piece', format: mangaFormat },
  getComicSeries: async (cvId: number) =>
    cvId === 404 ? null : { cvId, displayName: 'Absolute Batman (2024)' },
} as unknown as SerialsClient;

const deps: SerialDeps = {
  thoth: () => thoth,
  scriptorium: () => scriptorium,
};

/** A Thoth answer as the client wraps it: the HTTP status sits on `cause.response`. */
const thothError = (status: number) =>
  new Error('[thoth] Failed to add request', {
    cause: { response: { status } },
  });

const user = (email: string) => getRepository(User).findOneByOrFail({ email });

setupTestDb();

beforeEach(() => {
  settings.serials = {
    ...structuredClone(original.serials),
    mangaEnabled: true,
    comicsEnabled: true,
    followFuture: true,
    thoth: { url: 'http://thoth.test', apiKey: 'key' },
  };
  settings.books = {
    ...structuredClone(original.books),
    scriptorium: { url: 'http://scriptorium.test', apiKey: 'key' },
  };
  sent = [];
  sendNotificationMock.mock.resetCalls();
  thothStatus = 'wanted';
  thothFailure = undefined;
  mangaFormat = 'manga';
});

afterEach(() => {
  settings.serials = structuredClone(original.serials);
  settings.books = structuredClone(original.books);
});

describe('manga and comic requests', () => {
  it('sends an auto-approved request to Thoth and keeps its ids', async () => {
    const admin = await user('admin@seerr.dev');
    const request = await requestSerial(
      MediaType.MANGA,
      { seriesId: 377, fromUnit: '1', toUnit: null, isLoose: true },
      admin,
      deps
    );

    assert.equal(request.status, MediaRequestStatus.APPROVED);
    assert.deepEqual(sent, [
      {
        mediaType: 'manga',
        externalId: '377',
        rootFolder: '/manga',
        profileId: 11,
        seerrRequestId: request.id,
        unitKind: null,
        fromUnit: '1',
        toUnit: null,
        extraUnits: [],
        followFuture: true,
        isLoose: true,
        tradeCvIssueId: null,
      },
    ]);
    const serial = await getRepository(SerialRequest).findOneByOrFail({
      request: { id: request.id },
    });
    assert.equal(serial.thothRequestId, 71);
    assert.equal(serial.thothSeriesId, 5);
    const media = await getRepository(Media).findOneByOrFail({
      externalSource: 'mangabaka',
      externalId: '377',
    });
    assert.equal(media.mediaType, MediaType.MANGA);

    const [listed] = await attachSerialRequests([request]);
    assert.deepEqual('serialRequest' in listed && listed.serialRequest, {
      unitKind: null,
      fromUnit: '1',
      toUnit: null,
      extraUnits: [],
      isLoose: true,
      edition: null,
    });
  });

  it('passes a collected edition through to Thoth, counted in its own volumes', async () => {
    const admin = await user('admin@seerr.dev');
    const request = await requestSerial(
      MediaType.COMIC,
      {
        seriesId: 18166,
        fromUnit: '1',
        toUnit: '2',
        edition: {
          sourceId: 'metron-3902',
          name: 'The Walking Dead Compendium',
          kind: 'compendium',
          unitCount: 4,
        },
      },
      admin,
      deps
    );
    assert.deepEqual(sent[0].edition, {
      sourceId: 'metron-3902',
      name: 'The Walking Dead Compendium',
      kind: 'compendium',
      unitCount: 4,
    });
    assert.equal(sent[0].unitKind, 'volume');
    assert.equal(sent[0].rootFolder, '/comics');

    const info = await serialMediaInfo(MediaType.COMIC, 18166);
    assert.deepEqual(info?.requests[0].serialRequest?.edition, {
      sourceId: 'metron-3902',
      name: 'The Walking Dead Compendium',
      kind: 'compendium',
      unitCount: 4,
    });
    const serial = await getRepository(SerialRequest).findOneByOrFail({
      request: { id: request.id },
    });
    assert.equal(serial.editionKind, 'compendium');
  });

  it('sends no edition for Standard (left out or kind standard), and leaves out unknown fields', async () => {
    const admin = await user('admin@seerr.dev');
    await requestSerial(
      MediaType.MANGA,
      {
        seriesId: 377,
        edition: {
          sourceId: 'c-standard',
          name: 'Standard Edition',
          kind: 'standard',
          unitCount: 114,
        },
      },
      admin,
      deps
    );
    await requestSerial(
      MediaType.MANGA,
      {
        seriesId: 377,
        edition: { name: 'Box Set', kind: 'box_set' },
      },
      admin,
      deps
    );
    assert.equal('edition' in sent[0], false);
    assert.equal(sent[0].unitKind, null);
    assert.deepEqual(sent[1].edition, { name: 'Box Set', kind: 'box_set' });
    const info = await serialMediaInfo(MediaType.MANGA, 377);
    assert.equal(info?.requests[0].serialRequest?.edition, null);
  });

  it('refuses a malformed edition, or an edition with chapters, issues or loose chapters', async () => {
    const admin = await user('admin@seerr.dev');
    const edition = { sourceId: 'c-omnibus', name: '3-in-1', kind: 'omnibus' };
    for (const body of [
      { seriesId: 377, edition: { ...edition, kind: 'vizbig' } },
      { seriesId: 377, edition: { ...edition, name: '' } },
      { seriesId: 377, edition: { ...edition, sourceId: 'a b;' } },
      { seriesId: 377, edition, isLoose: true },
      { seriesId: 377, edition, unitKind: 'chapter' },
    ]) {
      await assert.rejects(
        requestSerial(
          MediaType.MANGA,
          body as Parameters<typeof requestSerial>[1],
          admin,
          deps
        ),
        SerialRequestValidationError
      );
    }
    assert.equal(sent.length, 0);
  });

  it('files light novels under the novel folder and never follows a list of units', async () => {
    mangaFormat = 'novel';
    const admin = await user('admin@seerr.dev');
    await requestSerial(
      MediaType.MANGA,
      { seriesId: 9, extraUnits: ['2', '5'] },
      admin,
      deps
    );
    assert.equal(sent[0].rootFolder, '/novels');
    assert.equal(sent[0].profileId, 12);
    assert.equal(sent[0].followFuture, false);
  });

  it('holds a pending request until it is approved, then the sync sends it', async () => {
    const demo = await user('demo@seerr.dev');
    demo.permissionsExt = PermissionExt.REQUEST_COMIC;
    await getRepository(User).save(demo);

    const request = await requestSerial(
      MediaType.COMIC,
      { seriesId: 160294, fromUnit: '1', toUnit: '12' },
      demo,
      deps
    );
    assert.equal(request.status, MediaRequestStatus.PENDING);
    assert.equal(sent.length, 0);
    assert.deepEqual(notified(), [Notification.MEDIA_PENDING]);

    request.status = MediaRequestStatus.APPROVED;
    await getRepository(MediaRequest).save(request);
    await syncSerialRequests(deps);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].rootFolder, '/comics');
    assert.equal(sent[0].followFuture, false, 'a closed range never follows');

    await syncSerialRequests(deps);
    assert.equal(sent.length, 1, 'a sent request is not sent again');
  });

  it('completes a request Thoth reports available', async () => {
    const admin = await user('admin@seerr.dev');
    const request = await requestSerial(
      MediaType.MANGA,
      { seriesId: 377 },
      admin,
      deps
    );

    await syncSerialRequests(deps);
    let stored = await getRepository(MediaRequest).findOneOrFail({
      where: { id: request.id },
      relations: { media: true },
    });
    assert.equal(stored.status, MediaRequestStatus.APPROVED);
    assert.equal(stored.media.status, MediaStatus.PROCESSING);

    thothStatus = 'available';
    await syncSerialRequests(deps);
    stored = await getRepository(MediaRequest).findOneOrFail({
      where: { id: request.id },
      relations: { media: true },
    });
    assert.equal(stored.status, MediaRequestStatus.COMPLETED);
    assert.equal(stored.media.status, MediaStatus.AVAILABLE);
    assert.deepEqual(notified(), [
      Notification.MEDIA_AUTO_APPROVED,
      Notification.MEDIA_AVAILABLE,
    ]);
  });

  it('fails a request Thoth refuses or cannot be reached for, as Radarr and Sonarr do', async () => {
    const admin = await user('admin@seerr.dev');
    for (const failure of [
      thothError(400),
      new Error('connect ECONNREFUSED'),
    ]) {
      thothFailure = failure;
      sendNotificationMock.mock.resetCalls();
      const request = await requestSerial(
        MediaType.MANGA,
        { seriesId: 1 },
        admin,
        deps
      );
      assert.equal(
        (await getRepository(MediaRequest).findOneByOrFail({ id: request.id }))
          .status,
        MediaRequestStatus.FAILED
      );
      assert.deepEqual(notified(), [
        Notification.MEDIA_AUTO_APPROVED,
        Notification.MEDIA_FAILED,
      ]);
    }

    thothFailure = undefined;
    await syncSerialRequests(deps);
    assert.equal(sent.length, 0, 'the sync never resends a failed request');
  });

  it('refuses without permission, with the section off, without Thoth or with bad units', async () => {
    const demo = await user('demo@seerr.dev');
    const admin = await user('admin@seerr.dev');
    await assert.rejects(
      requestSerial(MediaType.MANGA, { seriesId: 377 }, demo, deps),
      RequestPermissionError
    );
    await assert.rejects(
      requestSerial(
        MediaType.MANGA,
        { seriesId: 377, fromUnit: 'v1; drop' },
        admin,
        deps
      ),
      SerialRequestValidationError
    );
    settings.serials = { ...settings.serials, thoth: { url: '', apiKey: '' } };
    await assert.rejects(
      requestSerial(MediaType.MANGA, { seriesId: 377 }, admin, deps),
      ThothNotConfiguredError
    );
    settings.serials = { ...settings.serials, comicsEnabled: false };
    await assert.rejects(
      requestSerial(MediaType.COMIC, { seriesId: 1 }, admin, deps),
      SerialsDisabledError
    );
    assert.equal(sent.length, 0);
  });

  it('counts a series request as one against the shared book quota', async () => {
    const demo = await user('demo@seerr.dev');
    demo.permissionsExt =
      PermissionExt.REQUEST_MANGA | PermissionExt.REQUEST_COMIC;
    demo.bookQuotaLimit = 1;
    demo.bookQuotaDays = 7;
    await getRepository(User).save(demo);

    await requestSerial(
      MediaType.MANGA,
      { seriesId: 377, fromUnit: '1', toUnit: '40' },
      demo,
      deps
    );
    await assert.rejects(
      requestSerial(MediaType.COMIC, { seriesId: 160294 }, demo, deps),
      QuotaRestrictedError
    );
    await assert.rejects(
      requestSerial(
        MediaType.MANGA,
        { seriesId: 377, edition: { name: 'Box Set', kind: 'box_set' } },
        demo,
        deps
      ),
      QuotaRestrictedError,
      'an edition request counts like any series request'
    );
  });

  it('uses the root folder and profile an advanced requester chose, and ignores others', async () => {
    const admin = await user('admin@seerr.dev');
    const demo = await user('demo@seerr.dev');
    demo.permissionsExt =
      PermissionExt.REQUEST_MANGA | PermissionExt.AUTO_APPROVE_MANGA;
    await getRepository(User).save(demo);

    await requestSerial(
      MediaType.MANGA,
      { seriesId: 377, rootFolder: '/manga-colour', profileId: 14 },
      admin,
      deps
    );
    await requestSerial(
      MediaType.MANGA,
      { seriesId: 378, rootFolder: '/manga-colour', profileId: 14 },
      demo,
      deps
    );
    assert.deepEqual(
      sent.map((body) => [body.rootFolder, body.profileId]),
      [
        ['/manga-colour', 14],
        ['/manga', 11],
      ]
    );
    await assert.rejects(
      requestSerial(
        MediaType.MANGA,
        { seriesId: 379, rootFolder: 'relative' },
        admin,
        deps
      ),
      SerialRequestValidationError
    );
  });

  it("gives the Manage panel the requests' users, the issues and the Thoth link", async () => {
    const admin = await user('admin@seerr.dev');
    await requestSerial(MediaType.MANGA, { seriesId: 377 }, admin, deps);

    const withoutUrl = await serialMediaInfo(MediaType.MANGA, 377);
    assert.equal(withoutUrl?.thothUrl, null);
    assert.deepEqual(withoutUrl?.issues, []);
    assert.equal(withoutUrl?.requests[0].type, MediaType.MANGA);
    assert.equal(withoutUrl?.requests[0].requestedBy.id, admin.id);
    assert.ok('avatar' in (withoutUrl?.requests[0].requestedBy ?? {}));

    settings.serials.thoth.externalUrl = 'https://thoth.example/';
    const withUrl = await serialMediaInfo(MediaType.MANGA, 377);
    assert.equal(withUrl?.thothUrl, 'https://thoth.example/series/?id=5');
  });
});
