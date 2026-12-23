import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';

import NabusAPI, { type NabusRequestOptions } from '@server/books/api/nabus';
import { updateBookRequestStatus } from '@server/books/lib/bookRequest';
import { recordBookAdded, refreshBookStatus } from '@server/books/lib/status';
import {
  MediaRequestStatus,
  MediaStatus,
  MediaType,
} from '@server/constants/media';
import { getRepository } from '@server/datasource';
import Media from '@server/entity/Media';
import { MediaRequest } from '@server/entity/MediaRequest';
import { User } from '@server/entity/User';
import Edition from '@server/entity/books/Edition';
import EditionRequest from '@server/entity/books/EditionRequest';
import downloadTracker from '@server/lib/downloadtracker';
import { getSettings, type NabusSettings } from '@server/lib/settings';
import { setupTestDb } from '@server/test/db';

const S = MediaRequestStatus;
const settings = getSettings();
const originalBooks = structuredClone(settings.books);
let queuedAsins: string[] = [];
let nabusStatus = 'missing';

mock.method(MediaRequest, 'sendNotification', async () => undefined);
const addRequest = mock.method(
  NabusAPI.prototype,
  'addRequest',
  async ({ seerrRequestId }: NabusRequestOptions) => ({
    id: 1000 + seerrRequestId,
    status: nabusStatus,
  })
);
const cancelRequest = mock.method(
  NabusAPI.prototype,
  'cancelRequest',
  async () => undefined
);
mock.method(
  downloadTracker,
  'getBookProgress',
  ({ asins = [] }: { asins?: (string | null | undefined)[] }) =>
    asins.filter((asin) => asin && queuedAsins.includes(asin))
);

setupTestDb();

beforeEach(() => {
  settings.books.enabled = true;
  settings.books.nabus = [
    {
      id: 7,
      name: 'Primary',
      hostname: 'nabus.example.invalid',
      port: 8080,
      useSsl: false,
      apiKey: 'nabus-test-key',
      isDefault: true,
      syncEnabled: true,
      audiobookProfileId: 11,
      audiobookRootFolder: '/audiobooks',
      ebookProfileId: 22,
      ebookRootFolder: '/ebooks',
    } as NabusSettings,
  ];
  queuedAsins = [];
  nabusStatus = 'missing';
  addRequest.mock.resetCalls();
  cancelRequest.mock.resetCalls();
});

afterEach(() => {
  settings.books = structuredClone(originalBooks);
});

type Wanted = Pick<EditionRequest, 'format' | 'hardcoverEditionId' | 'asin'>;

const seedMedia = () =>
  getRepository(Media).save(
    new Media({
      mediaType: MediaType.BOOK,
      hardcoverId: 500,
      status: MediaStatus.PENDING,
    })
  );

const seedRequest = async (
  media: Media,
  wanted: Wanted[],
  status = S.APPROVED
) => {
  const requestedBy = await getRepository(User).findOneOrFail({
    where: { email: 'demo@seerr.dev' },
  });
  const request = await getRepository(MediaRequest).save(
    new MediaRequest({
      type: MediaType.BOOK,
      media,
      requestedBy,
      status,
      is4k: false,
    })
  );
  for (const edition of wanted) {
    await getRepository(EditionRequest).save(
      new EditionRequest({ ...edition, request, status })
    );
  }
  return request;
};

const seedEdition = (
  media: Media,
  format: 'audiobook' | 'ebook',
  hardcoverEditionId: number | null,
  status = MediaStatus.AVAILABLE
) =>
  getRepository(Edition).save(
    new Edition({
      media: Promise.resolve(media),
      format,
      hardcoverEditionId,
      status,
    })
  );

const requestStatus = async (id: number) =>
  (await getRepository(MediaRequest).findOneByOrFail({ id })).status;
const mediaStatus = async (id: number) =>
  (await getRepository(Media).findOneByOrFail({ id })).status;
const editionStatuses = async (id: number) =>
  (
    await getRepository(EditionRequest).find({
      where: { request: { id } },
      order: { id: 'ASC' },
    })
  ).map(({ status }) => status);

describe('completing book requests', () => {
  it('completes an approved request once its edition is available', async () => {
    const media = await seedMedia();
    await seedEdition(media, 'ebook', 20);
    const request = await seedRequest(media, [
      { format: 'ebook', hardcoverEditionId: 20 },
    ]);

    await refreshBookStatus(media.id);

    assert.equal(await requestStatus(request.id), S.COMPLETED);
    assert.deepEqual(await editionStatuses(request.id), [S.COMPLETED]);
    assert.equal(await mediaStatus(media.id), MediaStatus.AVAILABLE);
  });

  it('waits for every requested format', async () => {
    const media = await seedMedia();
    const audiobook = await seedEdition(
      media,
      'audiobook',
      10,
      MediaStatus.UNKNOWN
    );
    await seedEdition(media, 'ebook', 20);
    const request = await seedRequest(media, [
      { format: 'audiobook', hardcoverEditionId: 10 },
      { format: 'ebook', hardcoverEditionId: 20 },
    ]);

    await refreshBookStatus(media.id);
    assert.equal(await requestStatus(request.id), S.APPROVED);
    assert.deepEqual(await editionStatuses(request.id), [
      S.APPROVED,
      S.COMPLETED,
    ]);
    assert.equal(await mediaStatus(media.id), MediaStatus.PARTIALLY_AVAILABLE);

    audiobook.status = MediaStatus.AVAILABLE;
    await getRepository(Edition).save(audiobook);
    await refreshBookStatus(media.id);
    assert.equal(await requestStatus(request.id), S.COMPLETED);
    assert.equal(await mediaStatus(media.id), MediaStatus.AVAILABLE);
  });

  it('keeps a request for a second narration open', async () => {
    const media = await seedMedia();
    await seedEdition(media, 'audiobook', 10);
    await seedEdition(media, 'audiobook', 11, MediaStatus.UNKNOWN);
    const first = await seedRequest(media, [
      { format: 'audiobook', hardcoverEditionId: 10 },
    ]);
    const second = await seedRequest(media, [
      { format: 'audiobook', hardcoverEditionId: 11 },
    ]);

    await refreshBookStatus(media.id);

    assert.equal(await requestStatus(first.id), S.COMPLETED);
    assert.equal(await requestStatus(second.id), S.APPROVED);
  });

  it('completes an ASIN-only audiobook recognized as the book', async () => {
    const media = await seedMedia();
    const request = await seedRequest(media, [
      { format: 'audiobook', asin: 'B0TEST0001' },
    ]);
    await seedEdition(media, 'audiobook', null);

    await refreshBookStatus(media.id);

    assert.equal(await requestStatus(request.id), S.COMPLETED);
  });

  it('does not let a narration already in the library fulfil another', async () => {
    const media = await seedMedia();
    const edition = await seedEdition(media, 'audiobook', null);
    await getRepository(Edition)
      .createQueryBuilder()
      .update()
      .set({ updatedAt: new Date('2020-01-01T00:00:00Z') })
      .where({ id: edition.id })
      .execute();
    const request = await seedRequest(media, [
      { format: 'audiobook', asin: 'B0TEST0002' },
    ]);

    await refreshBookStatus(media.id);

    assert.equal(await requestStatus(request.id), S.APPROVED);
  });

  it('waits while nabus still has the ASIN queued', async () => {
    const media = await seedMedia();
    const request = await seedRequest(media, [
      { format: 'audiobook', asin: 'B0TEST0003' },
    ]);
    await seedEdition(media, 'audiobook', null);
    queuedAsins = ['B0TEST0003'];

    await refreshBookStatus(media.id);
    assert.equal(await requestStatus(request.id), S.APPROVED);

    queuedAsins = [];
    await refreshBookStatus(media.id);
    assert.equal(await requestStatus(request.id), S.COMPLETED);
  });

  it('completes a pending request without sending it to nabus', async () => {
    const media = await seedMedia();
    await seedEdition(media, 'ebook', 20);
    const request = await seedRequest(
      media,
      [{ format: 'ebook', hardcoverEditionId: 20 }],
      S.PENDING
    );

    await refreshBookStatus(media.id);

    assert.equal(await requestStatus(request.id), S.COMPLETED);
    assert.equal(addRequest.mock.callCount(), 0);
    assert.equal(cancelRequest.mock.callCount(), 0);
  });

  it('leaves declined requests alone and stays put when refreshed again', async () => {
    const media = await seedMedia();
    await seedEdition(media, 'ebook', 20);
    const declined = await seedRequest(
      media,
      [{ format: 'ebook', hardcoverEditionId: 20 }],
      S.DECLINED
    );
    const request = await seedRequest(media, [
      { format: 'ebook', hardcoverEditionId: 20 },
    ]);

    await refreshBookStatus(media.id);
    await refreshBookStatus(media.id);

    assert.equal(await requestStatus(declined.id), S.DECLINED);
    assert.equal(await requestStatus(request.id), S.COMPLETED);
    assert.equal(addRequest.mock.callCount(), 0);
  });

  it('marks a delivered book that left the library as deleted', async () => {
    const media = await seedMedia();
    const edition = await seedEdition(media, 'ebook', 20);
    const request = await seedRequest(media, [
      { format: 'ebook', hardcoverEditionId: 20 },
    ]);
    await refreshBookStatus(media.id);

    edition.status = MediaStatus.DELETED;
    await getRepository(Edition).save(edition);
    await refreshBookStatus(media.id);

    assert.equal(await requestStatus(request.id), S.COMPLETED);
    assert.equal(await mediaStatus(media.id), MediaStatus.DELETED);
  });

  it('keeps finished editions complete when the rest is approved', async () => {
    const media = await seedMedia();
    await seedEdition(media, 'audiobook', 10, MediaStatus.UNKNOWN);
    await seedEdition(media, 'ebook', 20);
    const request = await seedRequest(
      media,
      [
        { format: 'audiobook', hardcoverEditionId: 10 },
        { format: 'ebook', hardcoverEditionId: 20 },
      ],
      S.PENDING
    );
    await refreshBookStatus(media.id);

    request.status = S.APPROVED;
    const approved = await updateBookRequestStatus(request);

    assert.equal(approved.status, S.APPROVED);
    assert.deepEqual(await editionStatuses(request.id), [
      S.APPROVED,
      S.COMPLETED,
    ]);
    assert.deepEqual(
      addRequest.mock.calls.map((call) => call.arguments[0].format),
      ['audiobook']
    );
  });
});

describe('ASIN-only requests in nabus', () => {
  const approveAsin = async (media: Media, asin: string) => {
    const request = await seedRequest(
      media,
      [{ format: 'audiobook', asin }],
      S.PENDING
    );
    request.status = S.APPROVED;
    return updateBookRequestStatus(request);
  };

  it('remembers the nabus id, sends once and cancels on delete', async () => {
    const media = await seedMedia();
    const request = await approveAsin(media, 'B0TEST0004');
    const [editionRequest] = await getRepository(EditionRequest).find();
    assert.equal(editionRequest.externalServiceId, 1000 + editionRequest.id);
    assert.equal(editionRequest.serviceId, 7);

    const stored = await getRepository(MediaRequest).findOneByOrFail({
      id: request.id,
    });
    await getRepository(MediaRequest).save(stored);
    assert.equal(addRequest.mock.callCount(), 1);

    await getRepository(MediaRequest).remove(stored);
    assert.deepEqual(
      cancelRequest.mock.calls.map((call) => call.arguments),
      [[1000 + editionRequest.id]]
    );
  });

  it('does not cancel a nabus edition another request still needs', async () => {
    const media = await seedMedia();
    const first = await approveAsin(media, 'B0TEST0005');
    await approveAsin(media, 'B0TEST0005');
    await getRepository(EditionRequest).update(
      { asin: 'B0TEST0005' },
      { externalServiceId: 42 }
    );

    await getRepository(MediaRequest).remove(
      await getRepository(MediaRequest).findOneByOrFail({ id: first.id })
    );

    assert.equal(cancelRequest.mock.callCount(), 0);
  });

  it('completes at once when nabus already has the audiobook', async () => {
    nabusStatus = 'acquired';
    const request = await approveAsin(await seedMedia(), 'B0TEST0006');

    assert.equal(request.status, S.COMPLETED);
    assert.equal(await requestStatus(request.id), S.COMPLETED);
  });
});

describe('recordBookAdded', () => {
  it('only moves the added date forward', async () => {
    const media = await seedMedia();
    const older = new Date('2020-01-01T00:00:00Z');
    const newer = new Date('2030-01-01T00:00:00Z');
    const added = async () =>
      (await getRepository(Media).findOneByOrFail({ id: media.id }))
        .mediaAddedAt;

    await recordBookAdded(media, newer);
    assert.deepEqual(await added(), newer);
    await recordBookAdded(media, older);
    assert.deepEqual(await added(), newer);
    await recordBookAdded(media, undefined);
    assert.deepEqual(await added(), newer);
  });
});
