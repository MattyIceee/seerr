import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';

import { PermissionExt } from '@server/books/lib/permissionsExt';
import { booksEnabled } from '@server/books/lib/switch';
import { Permission } from '@server/lib/permissions';
import { getSettings } from '@server/lib/settings';
import {
  canBrowseBooks,
  getBookBrowseState,
  getBookListEndpoint,
  getDefaultBookListSlug,
  orderBookLists,
  resolveBookListSlug,
  withBookIds,
  type BookBrowseList,
} from './bookBrowse';

const catalogue: BookBrowseList[] = [
  {
    slug: 'audible-coming-soon',
    name: 'Audible Coming Soon',
    kind: 'upcoming',
  },
  { slug: 'nyt-hardcover-fiction', name: 'NYT Fiction', kind: 'bestseller' },
  { slug: 'apple-top-ebooks', name: 'Apple Top Ebooks', kind: 'bestseller' },
  {
    slug: 'hardcover-trending-year',
    name: 'Trending (Year)',
    kind: 'trending',
  },
  {
    slug: 'hardcover-trending-week',
    name: 'Trending (Week)',
    kind: 'trending',
  },
  {
    slug: 'apple-top-audiobooks',
    name: 'Apple Top Audiobooks',
    kind: 'bestseller',
  },
  {
    slug: 'hardcover-trending-month',
    name: 'Trending (Month)',
    kind: 'trending',
  },
];

describe('book list dropdown', () => {
  it('orders the catalogue and appends unknown lists', () => {
    assert.deepEqual(
      orderBookLists(catalogue).map((list) => list.slug),
      [
        'hardcover-trending-week',
        'hardcover-trending-month',
        'hardcover-trending-year',
        'apple-top-audiobooks',
        'apple-top-ebooks',
        'audible-coming-soon',
        'nyt-hardcover-fiction',
      ]
    );
  });

  it('omits lists the catalogue does not return', () => {
    const slugs = orderBookLists(catalogue.slice(0, 1)).map((l) => l.slug);
    assert.deepEqual(slugs, ['audible-coming-soon']);
  });

  it('defaults to trending week', () => {
    assert.equal(getDefaultBookListSlug(catalogue), 'hardcover-trending-week');
    assert.equal(
      resolveBookListSlug(catalogue, undefined),
      'hardcover-trending-week'
    );
  });

  it('falls back to the first trending list, then the first list', () => {
    const noWeek = catalogue.filter(
      (list) => list.slug !== 'hardcover-trending-week'
    );
    assert.equal(getDefaultBookListSlug(noWeek), 'hardcover-trending-year');
    assert.equal(
      getDefaultBookListSlug([catalogue[0], catalogue[1]]),
      'audible-coming-soon'
    );
    assert.equal(getDefaultBookListSlug([]), undefined);
  });

  it('honours a requested list only when it exists', () => {
    assert.equal(
      resolveBookListSlug(catalogue, 'apple-top-ebooks'),
      'apple-top-ebooks'
    );
    assert.equal(
      resolveBookListSlug(catalogue, 'gone'),
      'hardcover-trending-week'
    );
    assert.equal(
      resolveBookListSlug(catalogue, ['apple-top-ebooks', 'x']),
      'apple-top-ebooks'
    );
  });
});

describe('book list entries', () => {
  it('points at the selected list', () => {
    assert.equal(
      getBookListEndpoint('hardcover-trending-week'),
      '/api/v1/book/lists/hardcover-trending-week'
    );
  });

  it('skips entries without a book id', () => {
    const entries = [
      { id: 12 },
      { id: 0 },
      { id: null },
      {} as { id?: number },
      { id: 7 },
    ];
    assert.deepEqual(
      withBookIds(entries).map((entry) => entry.id),
      [12, 7]
    );
  });

  it('reports an error state for a failed load', () => {
    assert.equal(
      getBookBrowseState({
        loading: false,
        error: new Error('boom'),
        entryCount: 0,
      }),
      'error'
    );
    assert.equal(
      getBookBrowseState({ loading: true, error: undefined, entryCount: 0 }),
      'loading'
    );
    assert.equal(
      getBookBrowseState({ loading: false, error: undefined, entryCount: 0 }),
      'empty'
    );
    assert.equal(
      getBookBrowseState({ loading: false, error: undefined, entryCount: 4 }),
      'ready'
    );
  });
});

describe('books sidebar item', () => {
  const settings = getSettings();
  const originalEnabled = settings.books.enabled;
  const originalForce = process.env.BOOKS_FORCE_DISABLED;
  const requester = {
    permissions: Permission.REQUEST,
    permissionsExt: PermissionExt.REQUEST_EBOOK,
  };

  afterEach(() => {
    settings.books.enabled = originalEnabled;
    if (originalForce === undefined) {
      delete process.env.BOOKS_FORCE_DISABLED;
    } else {
      process.env.BOOKS_FORCE_DISABLED = originalForce;
    }
  });

  it('shows only when books are enabled', () => {
    delete process.env.BOOKS_FORCE_DISABLED;
    settings.books.enabled = true;
    assert.equal(
      canBrowseBooks(settings.fullPublicSettings.booksEnabled, requester),
      true
    );

    settings.books.enabled = false;
    assert.equal(
      canBrowseBooks(settings.fullPublicSettings.booksEnabled, requester),
      false
    );
  });

  it('is hidden with BOOKS_FORCE_DISABLED', () => {
    settings.books.enabled = true;
    process.env.BOOKS_FORCE_DISABLED = 'true';
    assert.equal(booksEnabled(), false);
    assert.equal(
      canBrowseBooks(settings.fullPublicSettings.booksEnabled, requester),
      false
    );
  });

  it('requires a book request permission unless admin', () => {
    const none = { permissions: Permission.REQUEST, permissionsExt: 0 };
    assert.equal(canBrowseBooks(true, none), false);
    assert.equal(canBrowseBooks(true, undefined), false);
    assert.equal(
      canBrowseBooks(true, {
        permissions: Permission.ADMIN,
        permissionsExt: 0,
      }),
      true
    );
    assert.equal(
      canBrowseBooks(true, {
        permissions: 0,
        permissionsExt: PermissionExt.REQUEST_AUDIOBOOK,
      }),
      true
    );
  });
});
