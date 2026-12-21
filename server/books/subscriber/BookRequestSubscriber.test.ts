import assert from 'node:assert/strict';
import {
  afterEach,
  beforeEach,
  describe,
  it,
  mock,
  type Mock,
} from 'node:test';

import NabusAPI, {
  type NabusFormat,
  type NabusRequestOptions,
} from '@server/books/api/nabus';
import type { ScriptoriumBook } from '@server/books/api/scriptorium';
import {
  requestBook,
  updateBookRequestStatus,
} from '@server/books/lib/bookRequest';
import { PermissionExt } from '@server/books/lib/permissionsExt';
import { BookRequestSubscriber } from '@server/books/subscriber/BookRequestSubscriber';
import {
  MediaRequestStatus,
  MediaStatus,
  MediaType,
} from '@server/constants/media';
import dataSource, { getRepository } from '@server/datasource';
import Media from '@server/entity/Media';
import { MediaRequest } from '@server/entity/MediaRequest';
import { User } from '@server/entity/User';
import Edition from '@server/entity/books/Edition';
import EditionRequest from '@server/entity/books/EditionRequest';
import { Permission } from '@server/lib/permissions';
import type { NabusSettings } from '@server/lib/settings';
import { getSettings } from '@server/lib/settings';
import logger from '@server/logger';
import { MediaRequestSubscriber } from '@server/subscriber/MediaRequestSubscriber';
import { setupTestDb } from '@server/test/db';
import type { EntityManager, InsertEvent } from 'typeorm';

const settings = getSettings();
const originalEnabled = settings.books.enabled;
const originalNabus = structuredClone(settings.books.nabus);
const originalForceDisabled = process.env.BOOKS_FORCE_DISABLED;
const addRequestMock = (
  mock.method(
    NabusAPI.prototype,
    'addRequest',
    async (options: NabusRequestOptions) => ({
      id: 1000 + options.seerrRequestId,
      status: 'queued',
    })
  ) as unknown as Mock<typeof NabusAPI.prototype.addRequest>
).mock;
const cancelRequestMock = (
  mock.method(
    NabusAPI.prototype,
    'cancelRequest',
    async () => undefined
  ) as unknown as Mock<typeof NabusAPI.prototype.cancelRequest>
).mock;
const errorMock = (
  mock.method(logger, 'error', () => undefined) as unknown as Mock<
    (...args: unknown[]) => void
  >
).mock;
const warnMock = (
  mock.method(logger, 'warn', () => undefined) as unknown as Mock<
    (...args: unknown[]) => void
  >
).mock;

mock.method(MediaRequest, 'sendNotification', async () => undefined);

const setForceDisabled = (value: string | undefined): void => {
  if (value === undefined) {
    delete process.env.BOOKS_FORCE_DISABLED;
  } else {
    process.env.BOOKS_FORCE_DISABLED = value;
  }
};

const createNabus = (
  overrides: Partial<NabusSettings> = {}
): NabusSettings => ({
  id: 7,
  name: 'Primary',
  hostname: 'nabus.example.invalid',
  port: 8080,
  useSsl: false,
  baseUrl: '/nabus',
  apiKey: 'nabus-test-key',
  isDefault: true,
  syncEnabled: true,
  audiobookProfileId: 11,
  audiobookRootFolder: '/audiobooks',
  ebookProfileId: 22,
  ebookRootFolder: '/ebooks',
  ...overrides,
});

const editionSeeds: {
  hardcoverEditionId: number;
  format: NabusFormat;
}[] = [
  { hardcoverEditionId: 101, format: 'audiobook' },
  { hardcoverEditionId: 102, format: 'audiobook' },
  { hardcoverEditionId: 201, format: 'ebook' },
];

const createBookRequest = async (
  status = MediaRequestStatus.PENDING
): Promise<MediaRequest> => {
  const requestedBy = await getRepository(User).findOneOrFail({
    where: { email: 'demo@seerr.dev' },
  });
  const media = await getRepository(Media).save(
    new Media({
      mediaType: MediaType.BOOK,
      hardcoverId: 1234,
      status: MediaStatus.PENDING,
    })
  );
  const request = await getRepository(MediaRequest).save(
    new MediaRequest({
      type: MediaType.BOOK,
      status,
      media,
      requestedBy,
      is4k: false,
    })
  );
  const editions = await getRepository(Edition).save(
    editionSeeds.map(
      (seed) =>
        new Edition({
          media: Promise.resolve(media),
          hardcoverEditionId: seed.hardcoverEditionId,
          format: seed.format,
          status: MediaStatus.UNKNOWN,
        })
    )
  );
  await getRepository(EditionRequest).save(
    editionSeeds.map(
      (seed) =>
        new EditionRequest({
          request,
          hardcoverEditionId: seed.hardcoverEditionId,
          format: seed.format,
          status,
        })
    )
  );

  assert.equal(editions.length, editionSeeds.length);
  return getRepository(MediaRequest).findOneOrFail({
    where: { id: request.id },
  });
};

const approve = async (request: MediaRequest): Promise<MediaRequest> => {
  request.status = MediaRequestStatus.APPROVED;
  const updated = await updateBookRequestStatus(request);
  return updated as MediaRequest;
};

const dispatchedOptions = (): NabusRequestOptions[] =>
  addRequestMock.calls.map((call) => call.arguments[0]);

const cancelledIds = (): number[] =>
  cancelRequestMock.calls.map((call) => call.arguments[0]);

const expectedOptions = (
  request: MediaRequest,
  editionRequests: EditionRequest[]
): NabusRequestOptions[] =>
  editionRequests.map((editionRequest) => ({
    hardcoverBookId: request.media.hardcoverId as number,
    hardcoverEditionId: editionRequest.hardcoverEditionId as number,
    format: editionRequest.format,
    rootFolder:
      editionRequest.format === 'audiobook' ? '/audiobooks' : '/ebooks',
    profileId: editionRequest.format === 'audiobook' ? 11 : 22,
    seerrRequestId: editionRequest.id,
  }));

setupTestDb();

beforeEach(() => {
  settings.books.enabled = true;
  settings.books.nabus = [createNabus()];
  setForceDisabled(undefined);
  addRequestMock.resetCalls();
  addRequestMock.mockImplementation(async (options: NabusRequestOptions) => ({
    id: 1000 + options.seerrRequestId,
    status: 'queued',
  }));
  cancelRequestMock.resetCalls();
  cancelRequestMock.mockImplementation(async () => undefined);
  errorMock.resetCalls();
  warnMock.resetCalls();
});

afterEach(() => {
  settings.books.enabled = originalEnabled;
  settings.books.nabus = structuredClone(originalNabus);
  setForceDisabled(originalForceDisabled);
});

describe('BookRequestSubscriber', () => {
  it('is registered for MediaRequest', () => {
    assert.equal(new BookRequestSubscriber().listenTo(), MediaRequest);
    assert.ok(
      dataSource.subscribers.some(
        (subscriber) => subscriber instanceof BookRequestSubscriber
      )
    );
  });

  it('dispatches one edition-exact nabus request per edition on approval', async () => {
    const request = await createBookRequest();

    const approved = await approve(request);
    const editionRequests = await getRepository(EditionRequest).find({
      where: { request: { id: request.id } },
      order: { id: 'ASC' },
    });

    assert.equal(approved.status, MediaRequestStatus.APPROVED);
    assert.deepEqual(
      dispatchedOptions(),
      expectedOptions(request, editionRequests)
    );
    assert.equal(addRequestMock.callCount(), editionRequests.length);
    assert.ok(
      editionRequests.every(
        (edition) => edition.status === MediaRequestStatus.APPROVED
      )
    );

    const editions = await getRepository(Edition).find({
      order: { hardcoverEditionId: 'ASC' },
    });
    for (const edition of editions) {
      const editionRequest = editionRequests.find(
        (candidate) =>
          candidate.hardcoverEditionId === edition.hardcoverEditionId
      );
      assert.ok(editionRequest);
      assert.equal(edition.externalServiceId, 1000 + editionRequest.id);
      assert.equal(edition.serviceId, 7);
    }
  });

  it('sends an ASIN for audiobooks but never for ebooks', async () => {
    const request = await createBookRequest();
    const editionRequests = await getRepository(EditionRequest).find({
      where: { request: { id: request.id } },
      order: { id: 'ASC' },
    });
    for (const editionRequest of editionRequests) {
      editionRequest.asin =
        editionRequest.format === 'audiobook' ? 'B0AUDIO001' : 'B0KINDLE01';
    }
    await getRepository(EditionRequest).save(editionRequests);

    await approve(request);

    assert.deepEqual(
      dispatchedOptions().map((options) => [options.format, options.asin]),
      [
        ['audiobook', 'B0AUDIO001'],
        ['audiobook', 'B0AUDIO001'],
        ['ebook', undefined],
      ]
    );
  });

  it('does not redispatch editions on repeated approved saves', async () => {
    const request = await approve(await createBookRequest());
    assert.equal(addRequestMock.callCount(), editionSeeds.length);

    await getRepository(MediaRequest).save(request);
    await getRepository(MediaRequest).save(request);

    assert.equal(addRequestMock.callCount(), editionSeeds.length);
    assert.equal(cancelRequestMock.callCount(), 0);
  });

  it('synchronizes edition statuses and dispatches on a direct approved save', async () => {
    const request = await createBookRequest();
    request.status = MediaRequestStatus.APPROVED;

    await getRepository(MediaRequest).save(request);

    const editionRequests = await getRepository(EditionRequest).find({
      where: { request: { id: request.id } },
    });
    assert.equal(addRequestMock.callCount(), editionSeeds.length);
    assert.ok(
      editionRequests.every(
        (edition) => edition.status === MediaRequestStatus.APPROVED
      )
    );
  });

  it('dispatches approved edition requests from afterInsert', async () => {
    settings.books.enabled = false;
    const request = await createBookRequest(MediaRequestStatus.APPROVED);
    settings.books.enabled = true;

    await new BookRequestSubscriber().afterInsert({
      entity: request,
      manager: dataSource.manager,
    } as InsertEvent<MediaRequest>);

    assert.equal(addRequestMock.callCount(), editionSeeds.length);
  });

  it('marks the parent and every edition FAILED when dispatch fails', async () => {
    const request = await createBookRequest();
    addRequestMock.mockImplementation(async () => {
      throw new Error('nabus unavailable');
    });

    const failed = await approve(request);

    assert.equal(failed.status, MediaRequestStatus.FAILED);
    assert.equal(
      (
        await getRepository(MediaRequest).findOneOrFail({
          where: { id: request.id },
        })
      ).status,
      MediaRequestStatus.FAILED
    );
    const editionRequests = await getRepository(EditionRequest).find({
      where: { request: { id: request.id } },
    });
    assert.ok(
      editionRequests.every(
        (edition) => edition.status === MediaRequestStatus.FAILED
      )
    );
    assert.ok(
      (await getRepository(Edition).find()).every(
        (edition) => edition.externalServiceId == null
      )
    );
    assert.equal(addRequestMock.callCount(), 1);
    assert.equal(errorMock.callCount(), 1);

    await getRepository(MediaRequest).save(request);
    assert.equal(addRequestMock.callCount(), 1);
  });

  it('retains successful dispatch IDs and retries only unsent editions after failure', async () => {
    const request = await createBookRequest();
    addRequestMock.mockImplementation(async (options: NabusRequestOptions) => {
      if (options.hardcoverEditionId === 102) {
        throw new Error('nabus unavailable');
      }
      return { id: 1000 + options.seerrRequestId, status: 'queued' };
    });

    const failed = await approve(request);
    assert.equal(failed.status, MediaRequestStatus.FAILED);
    assert.equal(addRequestMock.callCount(), 2);
    const firstEdition = await getRepository(Edition).findOneOrFail({
      where: { hardcoverEditionId: 101 },
    });
    const firstEditionRequest = await getRepository(
      EditionRequest
    ).findOneOrFail({
      where: {
        request: { id: request.id },
        hardcoverEditionId: 101,
      },
    });
    assert.equal(firstEdition.externalServiceId, 1000 + firstEditionRequest.id);

    addRequestMock.mockImplementation(async (options: NabusRequestOptions) => ({
      id: 1000 + options.seerrRequestId,
      status: 'queued',
    }));
    const retried = await approve(failed);

    assert.equal(retried.status, MediaRequestStatus.APPROVED);
    assert.deepEqual(
      dispatchedOptions().map((options) => options.hardcoverEditionId),
      [101, 102, 102, 201]
    );
    assert.ok(
      (await getRepository(Edition).find()).every(
        (edition) => edition.externalServiceId != null
      )
    );
  });

  it('marks dispatch configuration errors FAILED without calling nabus', async () => {
    const request = await createBookRequest();
    settings.books.nabus = [createNabus({ ebookProfileId: 0 })];

    const failed = await approve(request);

    assert.equal(failed.status, MediaRequestStatus.FAILED);
    assert.equal(addRequestMock.callCount(), 2);
    assert.equal(errorMock.callCount(), 1);
  });

  it('leaves requests approved and logs when no default nabus server exists', async () => {
    const request = await createBookRequest();
    settings.books.nabus = [createNabus({ isDefault: false })];

    const approved = await approve(request);

    assert.equal(approved.status, MediaRequestStatus.APPROVED);
    assert.equal(addRequestMock.callCount(), 0);
    assert.equal(warnMock.callCount(), 1);
  });

  it('cancels every dispatched edition when the request is deleted', async () => {
    const request = await approve(await createBookRequest());
    const editionRequests = await getRepository(EditionRequest).find({
      where: { request: { id: request.id } },
      order: { id: 'ASC' },
    });

    await getRepository(MediaRequest).remove(request);

    assert.deepEqual(
      cancelledIds(),
      editionRequests.map((edition) => 1000 + edition.id)
    );
    assert.equal(await getRepository(MediaRequest).count(), 0);
    assert.equal(await getRepository(EditionRequest).count(), 0);
    assert.ok(
      (await getRepository(Edition).find()).every(
        (edition) =>
          edition.externalServiceId == null && edition.serviceId == null
      )
    );
  });

  it('cancels every dispatched edition when the request is declined', async () => {
    const request = await approve(await createBookRequest());
    const editionRequests = await getRepository(EditionRequest).find({
      where: { request: { id: request.id } },
      order: { id: 'ASC' },
    });
    request.status = MediaRequestStatus.DECLINED;

    const declined = await updateBookRequestStatus(request);

    assert.equal(declined.status, MediaRequestStatus.DECLINED);
    assert.deepEqual(
      cancelledIds(),
      editionRequests.map((edition) => 1000 + edition.id)
    );
    assert.ok(
      (await getRepository(EditionRequest).find()).every(
        (edition) => edition.status === MediaRequestStatus.DECLINED
      )
    );
    assert.ok(
      (await getRepository(Edition).find()).every(
        (edition) =>
          edition.externalServiceId == null && edition.serviceId == null
      )
    );
  });

  it('logs cancellation failures without failing the decline or blocking other cancellations', async () => {
    const request = await approve(await createBookRequest());
    const firstEditionRequest = await getRepository(
      EditionRequest
    ).findOneOrFail({
      where: { request: { id: request.id } },
      order: { id: 'ASC' },
    });
    const firstNabusId = 1000 + firstEditionRequest.id;
    cancelRequestMock.mockImplementation(async (id: number) => {
      if (id === firstNabusId) {
        throw new Error('nabus unavailable');
      }
    });
    request.status = MediaRequestStatus.DECLINED;

    const declined = await updateBookRequestStatus(request);

    assert.equal(declined.status, MediaRequestStatus.DECLINED);
    assert.equal(cancelRequestMock.callCount(), editionSeeds.length);
    assert.equal(errorMock.callCount(), 1);
    const editions = await getRepository(Edition).find({
      order: { hardcoverEditionId: 'ASC' },
    });
    assert.equal(editions[0].externalServiceId, firstNabusId);
    assert.ok(
      editions
        .slice(1)
        .every(
          (edition) =>
            edition.externalServiceId == null && edition.serviceId == null
        )
    );
  });

  it('cancels on the originating nabus server instead of the current default', async () => {
    const request = await approve(await createBookRequest());
    const cancelledUrls: (string | undefined)[] = [];
    settings.books.nabus = [
      createNabus({ isDefault: false }),
      createNabus({ id: 8, port: 8081, apiKey: 'replacement-test-key' }),
    ];
    cancelRequestMock.mockImplementation(async function (this: NabusAPI) {
      const client = this as unknown as {
        axios: { defaults: { baseURL?: string } };
      };
      cancelledUrls.push(client.axios.defaults.baseURL);
    });
    request.status = MediaRequestStatus.DECLINED;

    await updateBookRequestStatus(request);

    assert.equal(cancelledUrls.length, editionSeeds.length);
    assert.ok(
      cancelledUrls.every(
        (url) => url === 'http://nabus.example.invalid:8080/nabus/api/v1'
      )
    );
  });

  it('makes no nabus calls when books are disabled', async () => {
    settings.books.enabled = false;
    const request = await createBookRequest();

    const approved = await approve(request);
    assert.equal(approved.status, MediaRequestStatus.APPROVED);
    request.status = MediaRequestStatus.DECLINED;
    await updateBookRequestStatus(request);

    assert.equal(addRequestMock.callCount(), 0);
    assert.equal(cancelRequestMock.callCount(), 0);
  });

  it('makes no nabus calls when books are force disabled', async () => {
    setForceDisabled('true');
    const request = await createBookRequest();

    const approved = await approve(request);
    assert.equal(approved.status, MediaRequestStatus.APPROVED);
    request.status = MediaRequestStatus.DECLINED;
    await updateBookRequestStatus(request);

    assert.equal(addRequestMock.callCount(), 0);
    assert.equal(cancelRequestMock.callCount(), 0);
  });

  it('makes no nabus calls for non-book requests', async () => {
    const requestedBy = await getRepository(User).findOneOrFail({
      where: { email: 'demo@seerr.dev' },
    });
    const media = await getRepository(Media).save(
      new Media({
        mediaType: MediaType.MOVIE,
        tmdbId: 555,
        status: MediaStatus.UNKNOWN,
      })
    );
    await getRepository(MediaRequest).save(
      new MediaRequest({
        type: MediaType.MOVIE,
        status: MediaRequestStatus.APPROVED,
        media,
        requestedBy,
        is4k: false,
      })
    );

    assert.equal(addRequestMock.callCount(), 0);
    assert.equal(cancelRequestMock.callCount(), 0);
  });
});

describe('MediaRequestSubscriber book regression', () => {
  it('does not dispatch approved book requests to Radarr or Sonarr', async () => {
    const request = new MediaRequest({
      type: MediaType.BOOK,
      status: MediaRequestStatus.APPROVED,
    });
    const manager = new Proxy({} as EntityManager, {
      get() {
        throw new Error('The upstream subscriber accessed a repository');
      },
    });
    const subscriber = new MediaRequestSubscriber();

    await subscriber.sendToRadarr(request, manager);
    await subscriber.sendToSonarr(request, manager);

    assert.equal(addRequestMock.callCount(), 0);
    assert.equal(cancelRequestMock.callCount(), 0);
  });
});

describe('requestBook dispatch (B-12 + B-16)', () => {
  const book = {
    id: 4321,
    title: 'Dispatch Book',
    subtitle: null,
    authors: [],
    usersCount: 0,
    hasAudiobook: true,
    hasEbook: true,
    series: [],
    ratingsCount: 0,
    tags: [],
    similarIds: [],
    editions: {
      audiobook: [
        {
          id: 101,
          bookId: 4321,
          format: 'audiobook',
          narrators: [],
          usersCount: 0,
        },
        {
          id: 102,
          bookId: 4321,
          format: 'audiobook',
          narrators: [],
          usersCount: 0,
        },
      ],
      ebook: [
        {
          id: 201,
          bookId: 4321,
          format: 'ebook',
          narrators: [],
          usersCount: 0,
        },
      ],
    },
    preferredEditions: { audiobook: 101, ebook: 201 },
    fetchedAt: '2026-01-01T00:00:00.000Z',
  } as unknown as ScriptoriumBook;
  const client = () => ({ getBook: async () => book });
  let sequence = 0;
  const user = (permissionsExt: number, permissions = Permission.NONE) => {
    sequence += 1;
    return getRepository(User).save(
      new User({
        email: `dispatch-${sequence}@seerr.dev`,
        avatar: '',
        permissions,
        permissionsExt,
      })
    );
  };
  const both = PermissionExt.REQUEST_AUDIOBOOK | PermissionExt.REQUEST_EBOOK;

  it('dispatches an auto-approved new request once its editions are saved', async () => {
    const admin = await user(both, Permission.ADMIN);
    await requestBook(
      {
        hardcoverId: book.id,
        editions: [{ format: 'audiobook' }, { format: 'ebook' }],
      },
      admin,
      client
    );

    assert.deepEqual(
      dispatchedOptions()
        .map((options) => options.hardcoverEditionId)
        .sort(),
      [101, 201]
    );
  });

  it('dispatches auto-approved editions added to an approved request, and only those', async () => {
    const requester = await user(both | PermissionExt.AUTO_APPROVE_AUDIOBOOK);
    await requestBook(
      { hardcoverId: book.id, editions: [{ format: 'audiobook' }] },
      requester,
      client
    );
    assert.deepEqual(
      dispatchedOptions().map((options) => options.hardcoverEditionId),
      [101]
    );

    await requestBook(
      {
        hardcoverId: book.id,
        editions: [{ format: 'audiobook', hardcoverEditionId: 102 }],
      },
      requester,
      client
    );
    assert.deepEqual(
      dispatchedOptions().map((options) => options.hardcoverEditionId),
      [101, 102]
    );

    // An ebook edition is not auto-approved for this user: it stays pending and is not sent.
    await requestBook(
      { hardcoverId: book.id, editions: [{ format: 'ebook' }] },
      requester,
      client
    );
    assert.deepEqual(
      dispatchedOptions().map((options) => options.hardcoverEditionId),
      [101, 102]
    );
    const pending = await getRepository(EditionRequest).findOneOrFail({
      where: { hardcoverEditionId: 201 },
    });
    assert.equal(pending.status, MediaRequestStatus.PENDING);
  });

  it('does not dispatch a pending new request', async () => {
    const requester = await user(both);
    await requestBook(
      { hardcoverId: book.id, editions: [{ format: 'audiobook' }] },
      requester,
      client
    );
    assert.equal(addRequestMock.calls.length, 0);
  });
});
