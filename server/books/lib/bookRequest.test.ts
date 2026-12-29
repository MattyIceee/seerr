import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';

import {
  ScriptoriumError,
  type ScriptoriumBook,
  type ScriptoriumEdition,
} from '@server/books/api/scriptorium';
import type { BookRequestBody } from '@server/books/interfaces/book';
import {
  BookNotFoundError,
  BookRequestValidationError,
  BooksDisabledError,
  getBookQuota,
  requestBook,
  updateBookRequestStatus,
} from '@server/books/lib/bookRequest';
import { PermissionExt } from '@server/books/lib/permissionsExt';
import {
  MediaRequestStatus,
  MediaStatus,
  MediaType,
} from '@server/constants/media';
import dataSource, { getRepository } from '@server/datasource';
import Media from '@server/entity/Media';
import {
  MediaRequest,
  QuotaRestrictedError,
  RequestPermissionError,
} from '@server/entity/MediaRequest';
import { User } from '@server/entity/User';
import Edition from '@server/entity/books/Edition';
import EditionRequest from '@server/entity/books/EditionRequest';
import { Notification } from '@server/lib/notifications';
import { Permission } from '@server/lib/permissions';
import { getSettings } from '@server/lib/settings';
import { setupTestDb } from '@server/test/db';

const sendNotificationMock = mock.method(
  MediaRequest,
  'sendNotification',
  async () => undefined
);

const settings = getSettings();
const originalEnabled = settings.books.enabled;
const originalDefaultQuota = { ...settings.books.defaultQuota };
const setDefaultQuota = (quota: {
  quotaLimit?: number;
  quotaDays?: number;
}): void => {
  settings.books.defaultQuota.quotaLimit = quota.quotaLimit;
  settings.books.defaultQuota.quotaDays = quota.quotaDays;
};
const books = new Map<number, ScriptoriumBook>();
const getBookMock = mock.fn(
  async (id: number): Promise<ScriptoriumBook | null> => books.get(id) ?? null
);
const clientFactory = () => ({ getBook: getBookMock });
let userSequence = 0;
let seedSequence = 0;

const makeEdition = (
  bookId: number,
  id: number,
  format: ScriptoriumEdition['format']
): ScriptoriumEdition => ({
  id,
  bookId,
  format,
  narrators: [],
  usersCount: 0,
});

const makeBook = (id: number): ScriptoriumBook => ({
  id,
  title: `Book ${id}`,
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
      makeEdition(id, 101, 'audiobook'),
      makeEdition(id, 102, 'audiobook'),
    ],
    ebook: [makeEdition(id, 201, 'ebook')],
  },
  preferredEditions: { audiobook: 101, ebook: 201 },
  fetchedAt: '2026-01-01T00:00:00.000Z',
});

const addBook = (id: number): ScriptoriumBook => {
  const book = makeBook(id);
  books.set(id, book);
  return book;
};

const createUser = async (
  permissionsExt = PermissionExt.REQUEST_AUDIOBOOK |
    PermissionExt.REQUEST_EBOOK,
  permissions = Permission.NONE,
  quota: { limit?: number; days?: number } = {}
): Promise<User> => {
  userSequence += 1;
  return getRepository(User).save(
    new User({
      email: `book-requester-${userSequence}@seerr.dev`,
      avatar: '',
      permissions,
      permissionsExt,
      bookQuotaLimit: quota.limit,
      bookQuotaDays: quota.days,
    })
  );
};

const requestBody = (
  hardcoverId: number,
  editions: BookRequestBody['editions']
): BookRequestBody => ({ hardcoverId, editions });

const seedRequest = async (
  requestedBy: User,
  options: {
    type?: MediaType;
    status?: MediaRequestStatus;
    createdAt?: Date;
    ignoreQuota?: boolean;
  } = {}
): Promise<MediaRequest> => {
  seedSequence += 1;
  const type = options.type ?? MediaType.BOOK;
  const media = await getRepository(Media).save(
    new Media({
      mediaType: type,
      hardcoverId: type === MediaType.BOOK ? 1000 + seedSequence : null,
      tmdbId: type === MediaType.BOOK ? null : 1000 + seedSequence,
      status: MediaStatus.PENDING,
    })
  );
  const request = await getRepository(MediaRequest).save(
    new MediaRequest({
      type,
      media,
      requestedBy,
      status: options.status ?? MediaRequestStatus.APPROVED,
      is4k: false,
      ignoreQuota: options.ignoreQuota ?? false,
    })
  );

  if (options.createdAt) {
    await getRepository(MediaRequest).update(request.id, {
      createdAt: options.createdAt,
    });
  }

  return request;
};

setupTestDb();

beforeEach(() => {
  books.clear();
  getBookMock.mock.resetCalls();
  sendNotificationMock.mock.resetCalls();
  settings.books.enabled = true;
  setDefaultQuota({});
});

afterEach(() => {
  settings.books.enabled = originalEnabled;
  setDefaultQuota(originalDefaultQuota);
});

describe('book request validation and permissions', () => {
  it('requires books to be enabled', async () => {
    settings.books.enabled = false;
    const user = await createUser();

    await assert.rejects(
      () =>
        requestBook(
          requestBody(100, [{ format: 'audiobook' }]),
          user,
          clientFactory
        ),
      BooksDisabledError
    );
    assert.equal(getBookMock.mock.callCount(), 0);
  });

  it('requires at least one edition', async () => {
    const user = await createUser();

    await assert.rejects(
      () => requestBook(requestBody(100, []), user, clientFactory),
      BookRequestValidationError
    );
    assert.equal(getBookMock.mock.callCount(), 0);
    assert.equal(await getRepository(MediaRequest).count(), 0);
  });

  for (const format of ['audiobook', 'ebook'] as const) {
    const permission =
      format === 'audiobook'
        ? PermissionExt.REQUEST_AUDIOBOOK
        : PermissionExt.REQUEST_EBOOK;
    const otherPermission =
      format === 'audiobook'
        ? PermissionExt.REQUEST_EBOOK
        : PermissionExt.REQUEST_AUDIOBOOK;

    it(`allows a user with ${format} request permission`, async () => {
      addBook(100);
      const user = await createUser(permission);

      const result = await requestBook(
        requestBody(100, [{ format }]),
        user,
        clientFactory
      );

      assert.equal(result.status, MediaRequestStatus.PENDING);
      assert.equal(result.editionRequests[0].format, format);
    });

    it(`rejects ${format} without its permission and names the format`, async () => {
      const user = await createUser(otherPermission);

      await assert.rejects(
        () => requestBook(requestBody(100, [{ format }]), user, clientFactory),
        (error: unknown) =>
          error instanceof RequestPermissionError &&
          error.message.includes(format)
      );
      assert.equal(getBookMock.mock.callCount(), 0);
    });
  }

  it('does not inherit generic request or auto-approve permissions', async () => {
    const user = await createUser(
      PermissionExt.NONE,
      Permission.REQUEST | Permission.AUTO_APPROVE
    );

    await assert.rejects(
      () =>
        requestBook(
          requestBody(100, [{ format: 'audiobook' }]),
          user,
          clientFactory
        ),
      RequestPermissionError
    );
  });

  it('allows both formats with both extended request permissions', async () => {
    addBook(100);
    const user = await createUser();

    const result = await requestBook(
      requestBody(100, [
        { format: 'audiobook', hardcoverEditionId: 101 },
        { format: 'ebook', hardcoverEditionId: 201 },
      ]),
      user,
      clientFactory
    );

    assert.equal(result.editionRequests.length, 2);
    assert.equal(await getRepository(MediaRequest).count(), 1);
  });

  it('allows admins without extended permission bits', async () => {
    addBook(100);
    const user = await createUser(PermissionExt.NONE, Permission.ADMIN);

    const result = await requestBook(
      requestBody(100, [{ format: 'audiobook' }, { format: 'ebook' }]),
      user,
      clientFactory
    );

    assert.equal(result.status, MediaRequestStatus.APPROVED);
    assert.ok(
      result.editionRequests.every(
        (edition) => edition.status === MediaRequestStatus.APPROVED
      )
    );
  });
});

describe('book edition resolution', () => {
  it('falls back to the preferred edition for each format', async () => {
    addBook(100);
    const user = await createUser();

    const result = await requestBook(
      requestBody(100, [{ format: 'audiobook' }, { format: 'ebook' }]),
      user,
      clientFactory
    );

    assert.deepEqual(
      result.editionRequests.map((edition) => edition.hardcoverEditionId),
      [101, 201]
    );
  });

  it('keeps the edition ASIN for audiobooks only', async () => {
    const book = addBook(100);
    book.editions.audiobook[0].asin = 'B0AUDIO001';
    book.editions.ebook[0].asin = 'B0KINDLE01';
    const user = await createUser();

    const result = await requestBook(
      requestBody(100, [{ format: 'audiobook' }, { format: 'ebook' }]),
      user,
      clientFactory
    );

    assert.deepEqual(
      result.editionRequests.map((edition) => [edition.format, edition.asin]),
      [
        ['audiobook', 'B0AUDIO001'],
        ['ebook', null],
      ]
    );
  });

  it('uses an explicitly selected non-preferred edition', async () => {
    addBook(100);
    const user = await createUser();

    const result = await requestBook(
      requestBody(100, [{ format: 'audiobook', hardcoverEditionId: 102 }]),
      user,
      clientFactory
    );

    assert.equal(result.editionRequests[0].hardcoverEditionId, 102);
    const editions = await getRepository(Edition).find();
    assert.deepEqual(
      editions.map((edition) => edition.hardcoverEditionId),
      [102]
    );
  });

  it('creates two audiobook editions in one request and charges quota once', async () => {
    addBook(100);
    const user = await createUser(undefined, undefined, { limit: 1 });

    const result = await requestBook(
      requestBody(100, [
        { format: 'audiobook', hardcoverEditionId: 101 },
        { format: 'audiobook', hardcoverEditionId: 102 },
      ]),
      user,
      clientFactory
    );

    assert.equal(result.editionRequests.length, 2);
    assert.ok(
      result.editionRequests.every((edition) => edition.format === 'audiobook')
    );
    assert.equal(await getRepository(EditionRequest).count(), 2);
    assert.deepEqual(await getBookQuota(user), {
      limit: 1,
      days: undefined,
      used: 1,
      remaining: 0,
      restricted: true,
    });
  });

  it('drops exact duplicates after resolving preferred editions', async () => {
    addBook(100);
    const user = await createUser();

    const result = await requestBook(
      requestBody(100, [
        { format: 'audiobook', hardcoverEditionId: 101 },
        { format: 'audiobook' },
        { format: 'audiobook', hardcoverEditionId: 101 },
      ]),
      user,
      clientFactory
    );

    assert.equal(result.editionRequests.length, 1);
    assert.equal(await getRepository(Edition).count(), 1);
    assert.equal(await getRepository(EditionRequest).count(), 1);
  });

  it('rejects an edition with the wrong format', async () => {
    addBook(100);
    const user = await createUser();

    await assert.rejects(
      () =>
        requestBook(
          requestBody(100, [{ format: 'audiobook', hardcoverEditionId: 201 }]),
          user,
          clientFactory
        ),
      BookRequestValidationError
    );
    assert.equal(await getRepository(Media).count(), 0);
  });

  it('rejects an edition that belongs to another book', async () => {
    const book = addBook(100);
    book.editions.audiobook[0].bookId = 999;
    const user = await createUser();

    await assert.rejects(
      () =>
        requestBook(
          requestBody(100, [{ format: 'audiobook', hardcoverEditionId: 101 }]),
          user,
          clientFactory
        ),
      BookRequestValidationError
    );
  });

  it('rejects an unknown edition', async () => {
    addBook(100);
    const user = await createUser();

    await assert.rejects(
      () =>
        requestBook(
          requestBody(100, [{ format: 'audiobook', hardcoverEditionId: 999 }]),
          user,
          clientFactory
        ),
      BookRequestValidationError
    );
  });

  it('rejects invalid edition IDs', async () => {
    addBook(100);
    const user = await createUser();

    await assert.rejects(
      () =>
        requestBook(
          requestBody(100, [{ format: 'audiobook', hardcoverEditionId: 0 }]),
          user,
          clientFactory
        ),
      BookRequestValidationError
    );
  });

  it('reports when no preferred edition is available', async () => {
    const book = addBook(100);
    book.preferredEditions.audiobook = null;
    const user = await createUser();

    await assert.rejects(
      () =>
        requestBook(
          requestBody(100, [{ format: 'audiobook' }]),
          user,
          clientFactory
        ),
      (error: unknown) =>
        error instanceof BookRequestValidationError &&
        error.message.includes('no audiobook edition available')
    );

    const explicit = await requestBook(
      requestBody(100, [{ format: 'audiobook', hardcoverEditionId: 102 }]),
      user,
      clientFactory
    );
    assert.equal(explicit.editionRequests[0].hardcoverEditionId, 102);
  });

  it('does not substitute another edition for a stale preferred edition', async () => {
    const book = addBook(100);
    book.preferredEditions.audiobook = 999;
    const user = await createUser();

    await assert.rejects(
      () =>
        requestBook(
          requestBody(100, [{ format: 'audiobook' }]),
          user,
          clientFactory
        ),
      BookRequestValidationError
    );
    assert.equal(await getRepository(MediaRequest).count(), 0);
  });

  it('reports a missing book', async () => {
    const user = await createUser();

    await assert.rejects(
      () =>
        requestBook(
          requestBody(999, [{ format: 'audiobook' }]),
          user,
          clientFactory
        ),
      BookNotFoundError
    );
  });

  it('propagates scriptorium failures without writing media', async () => {
    const user = await createUser();

    await assert.rejects(
      () =>
        requestBook(requestBody(100, [{ format: 'audiobook' }]), user, () => ({
          getBook: async () => {
            throw new ScriptoriumError(503, 'Unavailable');
          },
        })),
      ScriptoriumError
    );
    assert.equal(await getRepository(Media).count(), 0);
  });

  it('reuses an existing local edition without changing its availability', async () => {
    addBook(100);
    const user = await createUser();
    const media = await getRepository(Media).save(
      new Media({
        hardcoverId: 100,
        mediaType: MediaType.BOOK,
        status: MediaStatus.PROCESSING,
      })
    );
    await getRepository(Edition).save(
      new Edition({
        media: Promise.resolve(media),
        hardcoverEditionId: 101,
        format: 'audiobook',
        status: MediaStatus.AVAILABLE,
      })
    );

    const result = await requestBook(
      requestBody(100, [{ format: 'audiobook', hardcoverEditionId: 101 }]),
      user,
      clientFactory
    );

    assert.equal(result.media.status, MediaStatus.PROCESSING);
    assert.equal(await getRepository(Edition).count(), 1);
    const edition = await getRepository(Edition).findOneOrFail({
      where: { hardcoverEditionId: 101 },
    });
    assert.equal(edition.status, MediaStatus.AVAILABLE);
  });
});

describe('adding editions to an existing book request', () => {
  it('adds another edition of the same format without quota use and skips duplicates', async () => {
    addBook(100);
    const user = await createUser(undefined, undefined, { limit: 1 });
    const first = await requestBook(
      requestBody(100, [{ format: 'audiobook', hardcoverEditionId: 101 }]),
      user,
      clientFactory
    );

    const updated = await requestBook(
      requestBody(100, [
        { format: 'audiobook', hardcoverEditionId: 101 },
        { format: 'audiobook', hardcoverEditionId: 102 },
        { format: 'ebook', hardcoverEditionId: 201 },
      ]),
      user,
      clientFactory
    );

    assert.equal(updated.id, first.id);
    assert.deepEqual(
      updated.editionRequests.map((edition) => edition.hardcoverEditionId),
      [101, 102, 201]
    );
    assert.equal(await getRepository(MediaRequest).count(), 1);
    assert.equal((await getBookQuota(user)).used, 1);

    const duplicated = await requestBook(
      requestBody(100, [
        { format: 'audiobook', hardcoverEditionId: 101 },
        { format: 'audiobook', hardcoverEditionId: 102 },
      ]),
      user,
      clientFactory
    );

    assert.equal(duplicated.id, first.id);
    assert.equal(duplicated.editionRequests.length, 3);
    assert.equal(await getRepository(EditionRequest).count(), 3);
    assert.equal(await getRepository(Edition).count(), 3);
  });

  it('applies auto-approval only to new editions on an approved request', async () => {
    addBook(100);
    const user = await createUser(
      PermissionExt.REQUEST_AUDIOBOOK |
        PermissionExt.REQUEST_EBOOK |
        PermissionExt.AUTO_APPROVE_AUDIOBOOK |
        PermissionExt.AUTO_APPROVE_EBOOK,
      Permission.NONE,
      { limit: 1 }
    );
    const first = await requestBook(
      requestBody(100, [{ format: 'audiobook', hardcoverEditionId: 101 }]),
      user,
      clientFactory
    );
    assert.equal(first.status, MediaRequestStatus.APPROVED);

    const approvedAddition = await requestBook(
      requestBody(100, [{ format: 'audiobook', hardcoverEditionId: 102 }]),
      user,
      clientFactory
    );
    assert.equal(approvedAddition.status, MediaRequestStatus.APPROVED);
    assert.ok(
      approvedAddition.editionRequests.every(
        (edition) => edition.status === MediaRequestStatus.APPROVED
      )
    );

    user.permissionsExt =
      PermissionExt.REQUEST_AUDIOBOOK | PermissionExt.REQUEST_EBOOK;
    await getRepository(User).save(user);
    const pendingAddition = await requestBook(
      requestBody(100, [{ format: 'ebook' }]),
      user,
      clientFactory
    );

    assert.equal(pendingAddition.id, first.id);
    assert.equal(pendingAddition.status, MediaRequestStatus.APPROVED);
    assert.deepEqual(
      pendingAddition.editionRequests.map((edition) => edition.status),
      [
        MediaRequestStatus.APPROVED,
        MediaRequestStatus.APPROVED,
        MediaRequestStatus.PENDING,
      ]
    );
  });

  it('evaluates auto-approval only against editions that are actually new', async () => {
    addBook(100);
    const user = await createUser(
      PermissionExt.REQUEST_AUDIOBOOK |
        PermissionExt.REQUEST_EBOOK |
        PermissionExt.AUTO_APPROVE_AUDIOBOOK |
        PermissionExt.AUTO_APPROVE_EBOOK
    );
    const first = await requestBook(
      requestBody(100, [{ format: 'audiobook' }, { format: 'ebook' }]),
      user,
      clientFactory
    );
    user.permissionsExt =
      PermissionExt.REQUEST_AUDIOBOOK |
      PermissionExt.REQUEST_EBOOK |
      PermissionExt.AUTO_APPROVE_AUDIOBOOK;
    await getRepository(User).save(user);

    const updated = await requestBook(
      requestBody(100, [
        { format: 'ebook' },
        { format: 'audiobook', hardcoverEditionId: 102 },
      ]),
      user,
      clientFactory
    );

    assert.equal(updated.id, first.id);
    assert.deepEqual(
      updated.editionRequests.map((edition) => edition.status),
      [
        MediaRequestStatus.APPROVED,
        MediaRequestStatus.APPROVED,
        MediaRequestStatus.APPROVED,
      ]
    );
  });

  it('keeps additions pending on an existing pending request', async () => {
    addBook(100);
    const user = await createUser();
    const first = await requestBook(
      requestBody(100, [{ format: 'audiobook', hardcoverEditionId: 101 }]),
      user,
      clientFactory
    );

    user.permissionsExt |= PermissionExt.AUTO_APPROVE_AUDIOBOOK;
    await getRepository(User).save(user);
    const updated = await requestBook(
      requestBody(100, [{ format: 'audiobook', hardcoverEditionId: 102 }]),
      user,
      clientFactory
    );

    assert.equal(updated.id, first.id);
    assert.equal(updated.status, MediaRequestStatus.PENDING);
    assert.ok(
      updated.editionRequests.every(
        (edition) => edition.status === MediaRequestStatus.PENDING
      )
    );
  });

  it('does not add editions to another user request', async () => {
    addBook(100);
    const firstUser = await createUser();
    const secondUser = await createUser();
    const first = await requestBook(
      requestBody(100, [{ format: 'audiobook', hardcoverEditionId: 101 }]),
      firstUser,
      clientFactory
    );

    const second = await requestBook(
      requestBody(100, [{ format: 'audiobook', hardcoverEditionId: 102 }]),
      secondUser,
      clientFactory
    );

    assert.notEqual(second.id, first.id);
    assert.equal(second.media.id, first.media.id);
    assert.equal(await getRepository(Media).count(), 1);
    assert.equal(await getRepository(MediaRequest).count(), 2);
  });

  it('creates a new request when the previous request was declined', async () => {
    addBook(100);
    const user = await createUser(undefined, undefined, { limit: 2 });
    const first = await requestBook(
      requestBody(100, [{ format: 'audiobook', hardcoverEditionId: 101 }]),
      user,
      clientFactory
    );
    await getRepository(MediaRequest).update(first.id, {
      status: MediaRequestStatus.DECLINED,
    });

    const second = await requestBook(
      requestBody(100, [{ format: 'audiobook', hardcoverEditionId: 102 }]),
      user,
      clientFactory
    );

    assert.notEqual(second.id, first.id);
    assert.equal(await getRepository(MediaRequest).count(), 2);
    assert.equal((await getBookQuota(user)).used, 1);
  });
});

describe('book quota', () => {
  it('uses user overrides before default quota settings', async () => {
    setDefaultQuota({ quotaLimit: 1, quotaDays: 7 });
    const user = await createUser(undefined, undefined, { limit: 3, days: 2 });

    assert.deepEqual(await getBookQuota(user), {
      limit: 3,
      days: 2,
      used: 0,
      remaining: 3,
      restricted: false,
    });
  });

  it('falls back to default limit and days independently', async () => {
    setDefaultQuota({ quotaLimit: 4, quotaDays: 5 });
    const user = await createUser(undefined, undefined, { limit: 2 });

    assert.deepEqual(await getBookQuota(user), {
      limit: 2,
      days: 5,
      used: 0,
      remaining: 2,
      restricted: false,
    });
  });

  it('counts only non-declined book requests in the quota window', async () => {
    const user = await createUser(undefined, undefined, { limit: 5, days: 7 });
    const otherUser = await createUser();
    const oldDate = new Date();
    oldDate.setDate(oldDate.getDate() - 8);
    await seedRequest(user);
    await seedRequest(user, { status: MediaRequestStatus.COMPLETED });
    await seedRequest(user, { status: MediaRequestStatus.DECLINED });
    await seedRequest(user, { createdAt: oldDate });
    await seedRequest(user, { ignoreQuota: true });
    await seedRequest(user, { type: MediaType.MOVIE });
    await seedRequest(otherUser);

    assert.deepEqual(await getBookQuota(user), {
      limit: 5,
      days: 7,
      used: 2,
      remaining: 3,
      restricted: false,
    });
  });

  it('rejects a new book when quota is exhausted without writing rows', async () => {
    addBook(100);
    const user = await createUser(undefined, undefined, { limit: 1 });
    await seedRequest(user);

    await assert.rejects(
      () =>
        requestBook(
          requestBody(100, [{ format: 'audiobook' }]),
          user,
          clientFactory
        ),
      QuotaRestrictedError
    );
    assert.equal(await getRepository(MediaRequest).count(), 1);
    assert.equal(await getRepository(Media).count(), 1);
    assert.equal(await getRepository(Edition).count(), 0);
    assert.equal(await getRepository(EditionRequest).count(), 0);
  });

  it('allows requests outside the quota window', async () => {
    addBook(100);
    const user = await createUser(undefined, undefined, { limit: 1, days: 7 });
    const oldDate = new Date();
    oldDate.setDate(oldDate.getDate() - 8);
    await seedRequest(user, { createdAt: oldDate });

    const result = await requestBook(
      requestBody(100, [{ format: 'audiobook' }]),
      user,
      clientFactory
    );

    assert.equal(result.status, MediaRequestStatus.PENDING);
    assert.equal((await getBookQuota(user)).used, 1);
  });

  it('treats a zero limit as unlimited like upstream movie quota', async () => {
    addBook(100);
    const user = await createUser(undefined, undefined, { limit: 0 });
    await seedRequest(user);

    assert.deepEqual(await getBookQuota(user), {
      limit: 0,
      days: undefined,
      used: 0,
      remaining: undefined,
      restricted: false,
    });
    await requestBook(
      requestBody(100, [{ format: 'audiobook' }]),
      user,
      clientFactory
    );
    assert.equal(await getRepository(MediaRequest).count(), 2);
  });

  it('bypasses quota for MANAGE_USERS like upstream movie quota', async () => {
    addBook(100);
    const user = await createUser(undefined, Permission.MANAGE_USERS, {
      limit: 1,
    });
    await seedRequest(user);

    assert.deepEqual(await getBookQuota(user), {
      limit: 0,
      days: undefined,
      used: 0,
      remaining: undefined,
      restricted: false,
    });
    await requestBook(
      requestBody(100, [{ format: 'audiobook' }]),
      user,
      clientFactory
    );
    assert.equal(await getRepository(MediaRequest).count(), 2);
  });

  it('serializes quota use across concurrent requests for one user', async () => {
    addBook(100);
    addBook(101);
    const user = await createUser(undefined, undefined, { limit: 1 });

    const results = await Promise.allSettled([
      requestBook(
        requestBody(100, [{ format: 'audiobook' }]),
        user,
        clientFactory
      ),
      requestBook(
        requestBody(101, [{ format: 'audiobook' }]),
        user,
        clientFactory
      ),
    ]);

    assert.equal(
      results.filter((result) => result.status === 'fulfilled').length,
      1
    );
    assert.equal(
      results.filter((result) => result.status === 'rejected').length,
      1
    );
    assert.equal(await getRepository(MediaRequest).count(), 1);
    assert.equal(await getRepository(EditionRequest).count(), 1);
  });

  it('combines concurrent editions for the same book into one request', async () => {
    addBook(100);
    const user = await createUser(undefined, undefined, { limit: 1 });

    const results = await Promise.all([
      requestBook(
        requestBody(100, [{ format: 'audiobook', hardcoverEditionId: 101 }]),
        user,
        clientFactory
      ),
      requestBook(
        requestBody(100, [{ format: 'audiobook', hardcoverEditionId: 102 }]),
        user,
        clientFactory
      ),
    ]);

    assert.equal(results[0].id, results[1].id);
    assert.equal(await getRepository(MediaRequest).count(), 1);
    assert.equal(await getRepository(EditionRequest).count(), 2);
    assert.equal((await getBookQuota(user)).used, 1);
  });

  it('serializes media creation across concurrent users', async () => {
    addBook(100);
    const firstUser = await createUser();
    const secondUser = await createUser();

    const results = await Promise.all([
      requestBook(
        requestBody(100, [{ format: 'audiobook' }]),
        firstUser,
        clientFactory
      ),
      requestBook(
        requestBody(100, [{ format: 'audiobook' }]),
        secondUser,
        clientFactory
      ),
    ]);

    assert.notEqual(results[0].id, results[1].id);
    assert.equal(results[0].media.id, results[1].media.id);
    assert.equal(await getRepository(Media).count(), 1);
    assert.equal(await getRepository(MediaRequest).count(), 2);
  });
});

describe('book request auto-approval and media status', () => {
  const cases = [
    {
      name: 'no auto-approve permissions',
      permissionsExt: PermissionExt.NONE,
      expected: MediaRequestStatus.PENDING,
    },
    {
      name: 'one of two auto-approve permissions',
      permissionsExt: PermissionExt.AUTO_APPROVE_AUDIOBOOK,
      expected: MediaRequestStatus.PENDING,
    },
    {
      name: 'both auto-approve permissions',
      permissionsExt:
        PermissionExt.AUTO_APPROVE_AUDIOBOOK | PermissionExt.AUTO_APPROVE_EBOOK,
      expected: MediaRequestStatus.APPROVED,
    },
  ];

  for (const testCase of cases) {
    it(`sets ${testCase.name} on the request and every edition`, async () => {
      addBook(100);
      const user = await createUser(
        PermissionExt.REQUEST_AUDIOBOOK |
          PermissionExt.REQUEST_EBOOK |
          testCase.permissionsExt
      );

      const result = await requestBook(
        requestBody(100, [{ format: 'audiobook' }, { format: 'ebook' }]),
        user,
        clientFactory
      );

      assert.equal(result.status, testCase.expected);
      assert.ok(
        result.editionRequests.every(
          (edition) => edition.status === testCase.expected
        )
      );
      assert.equal(result.media.status, MediaStatus.PENDING);
      assert.equal(result.media.status4k, MediaStatus.UNKNOWN);
      if (testCase.expected === MediaRequestStatus.APPROVED) {
        assert.equal(result.modifiedBy?.id, user.id);
      } else {
        assert.equal(result.modifiedBy, undefined);
      }
    });
  }

  it('auto-approves multiple editions when every requested format is covered', async () => {
    addBook(100);
    const user = await createUser(
      PermissionExt.REQUEST_AUDIOBOOK | PermissionExt.AUTO_APPROVE_AUDIOBOOK
    );

    const result = await requestBook(
      requestBody(100, [
        { format: 'audiobook', hardcoverEditionId: 101 },
        { format: 'audiobook', hardcoverEditionId: 102 },
      ]),
      user,
      clientFactory
    );

    assert.equal(result.status, MediaRequestStatus.APPROVED);
    assert.equal(result.editionRequests.length, 2);
    assert.ok(
      result.editionRequests.every(
        (edition) => edition.status === MediaRequestStatus.APPROVED
      )
    );
  });

  it('marks unknown existing media pending for a new request', async () => {
    addBook(100);
    const user = await createUser();
    await getRepository(Media).save(
      new Media({ hardcoverId: 100, mediaType: MediaType.BOOK })
    );

    const result = await requestBook(
      requestBody(100, [{ format: 'audiobook' }]),
      user,
      clientFactory
    );

    assert.equal(result.media.status, MediaStatus.PENDING);
  });
});

describe('book request notifications', () => {
  const recordOrder = (events: string[]) => {
    const transaction = dataSource.transaction.bind(dataSource);
    const transactionMock = mock.method(
      dataSource,
      'transaction',
      async (...args: Parameters<typeof transaction>) => {
        const result = await transaction(...args);
        events.push('commit');
        return result;
      }
    );
    sendNotificationMock.mock.mockImplementation(async () => {
      events.push('notify');
    });

    return () => {
      transactionMock.mock.restore();
      sendNotificationMock.mock.mockImplementation(async () => undefined);
    };
  };

  for (const { name, permissionsExt, type } of [
    {
      name: 'a pending request',
      permissionsExt: PermissionExt.REQUEST_EBOOK,
      type: Notification.MEDIA_PENDING,
    },
    {
      name: 'an auto-approved request',
      permissionsExt:
        PermissionExt.REQUEST_EBOOK | PermissionExt.AUTO_APPROVE_EBOOK,
      type: Notification.MEDIA_AUTO_APPROVED,
    },
  ]) {
    it(`announces ${name} for a new book once, after the commit`, async () => {
      addBook(9001);
      const user = await createUser(permissionsExt);
      const events: string[] = [];
      const restore = recordOrder(events);

      try {
        await requestBook(
          requestBody(9001, [{ format: 'ebook' }]),
          user,
          clientFactory
        );
      } finally {
        restore();
      }

      assert.deepEqual(events, ['commit', 'notify']);
      const [request, media, sentType] = sendNotificationMock.mock.calls[0]
        .arguments as unknown as [MediaRequest, Media, Notification];
      assert.equal(sentType, type);
      assert.equal(media.hardcoverId, 9001);
      assert.equal(request.requestedBy.id, user.id);
    });
  }

  it('sends nothing when the request fails', async () => {
    const user = await createUser();

    await assert.rejects(
      requestBook(requestBody(9002, [{ format: 'ebook' }]), user, clientFactory)
    );

    assert.equal(sendNotificationMock.mock.callCount(), 0);
  });
});

describe('book request transactions and status synchronization', () => {
  it('rolls back media, editions, request, and edition requests on a mid-way failure', async () => {
    addBook(100);
    const user = await createUser();
    await dataSource.query(`
      CREATE TRIGGER fail_edition_request
      BEFORE INSERT ON edition_request
      WHEN NEW."hardcoverEditionId" = 102
      BEGIN
        SELECT RAISE(ABORT, 'forced edition request failure');
      END
    `);

    await assert.rejects(() =>
      requestBook(
        requestBody(100, [
          { format: 'audiobook', hardcoverEditionId: 101 },
          { format: 'audiobook', hardcoverEditionId: 102 },
        ]),
        user,
        clientFactory
      )
    );

    assert.equal(await getRepository(Media).count(), 0);
    assert.equal(await getRepository(Edition).count(), 0);
    assert.equal(await getRepository(MediaRequest).count(), 0);
    assert.equal(await getRepository(EditionRequest).count(), 0);
  });

  it('rolls back a partially added set of editions', async () => {
    addBook(100);
    const user = await createUser();
    const first = await requestBook(
      requestBody(100, [{ format: 'audiobook', hardcoverEditionId: 101 }]),
      user,
      clientFactory
    );
    await dataSource.query(`
      CREATE TRIGGER fail_edition_request
      BEFORE INSERT ON edition_request
      WHEN NEW."hardcoverEditionId" = 102
      BEGIN
        SELECT RAISE(ABORT, 'forced edition request failure');
      END
    `);

    await assert.rejects(() =>
      requestBook(
        requestBody(100, [
          { format: 'audiobook', hardcoverEditionId: 101 },
          { format: 'audiobook', hardcoverEditionId: 102 },
          { format: 'ebook' },
        ]),
        user,
        clientFactory
      )
    );

    assert.equal(await getRepository(MediaRequest).count(), 1);
    assert.equal(await getRepository(Edition).count(), 1);
    assert.equal(await getRepository(EditionRequest).count(), 1);
    const persisted = await getRepository(MediaRequest).findOneOrFail({
      where: { id: first.id },
    });
    assert.equal(persisted.status, MediaRequestStatus.PENDING);
  });

  it('updates every edition status with the parent request', async () => {
    addBook(100);
    const user = await createUser();
    const request = await requestBook(
      requestBody(100, [
        { format: 'audiobook', hardcoverEditionId: 101 },
        { format: 'ebook', hardcoverEditionId: 201 },
      ]),
      user,
      clientFactory
    );

    request.status = MediaRequestStatus.APPROVED;
    const approved = await updateBookRequestStatus(request);
    assert.equal(approved.editionRequests.length, 2);
    assert.ok(
      approved.editionRequests.every(
        (edition) => edition.status === MediaRequestStatus.APPROVED
      )
    );

    request.status = MediaRequestStatus.DECLINED;
    await updateBookRequestStatus(request);
    const editionRequests = await getRepository(EditionRequest).find();
    assert.ok(
      editionRequests.every(
        (edition) => edition.status === MediaRequestStatus.DECLINED
      )
    );
  });

  it('rolls back edition status changes when the parent save fails', async () => {
    addBook(100);
    const user = await createUser();
    const request = await requestBook(
      requestBody(100, [
        { format: 'audiobook', hardcoverEditionId: 101 },
        { format: 'ebook', hardcoverEditionId: 201 },
      ]),
      user,
      clientFactory
    );
    await dataSource.query(`
      CREATE TRIGGER fail_request_status
      BEFORE UPDATE OF status ON media_request
      BEGIN
        SELECT RAISE(ABORT, 'forced request status failure');
      END
    `);
    request.status = MediaRequestStatus.APPROVED;

    await assert.rejects(() => updateBookRequestStatus(request));

    const persisted = await getRepository(MediaRequest).findOneOrFail({
      where: { id: request.id },
    });
    assert.equal(persisted.status, MediaRequestStatus.PENDING);
    const editionRequests = await getRepository(EditionRequest).find();
    assert.ok(
      editionRequests.every(
        (edition) => edition.status === MediaRequestStatus.PENDING
      )
    );
  });
});
