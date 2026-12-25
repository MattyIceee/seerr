import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type {
  BookAudioChoice,
  BookEdition,
} from '@server/books/interfaces/book';
import { MediaStatus } from '@server/constants/media';
import { getOptionId } from './BookRequestModal/requestSelection';

import {
  formatRating,
  formatSeriesPosition,
  getEditionPreviews,
  getFormatStatus,
  getLifespan,
  getRuntimeParts,
  getTopRatedChoice,
  groupEditions,
  hasRequestableFormat,
  isPreferredEdition,
} from './bookInfo';

const edition = (
  id: number,
  format: BookEdition['format'],
  status?: MediaStatus
): BookEdition => ({
  id,
  bookId: 1,
  format,
  narrators: [],
  usersCount: 0,
  ...(status !== undefined ? { status } : {}),
});

describe('groupEditions', () => {
  it('groups an audiobook and ebook book, preferred edition first', () => {
    const groups = groupEditions({
      editions: {
        audiobook: [edition(1, 'audiobook'), edition(2, 'audiobook')],
        ebook: [edition(3, 'ebook')],
      },
      preferredEditions: { audiobook: 2, ebook: 3 },
    });

    assert.deepEqual(
      groups.map((group) => [group.format, group.editions.map(getOptionId)]),
      [
        ['audiobook', ['2', '1']],
        ['ebook', ['3']],
      ]
    );
  });

  it("lists Audible's audiobooks instead of Hardcover's, keeping requested ones", () => {
    const groups = groupEditions({
      editions: {
        audiobook: [
          {
            ...edition(1, 'audiobook', MediaStatus.AVAILABLE),
            asin: 'B0LINKED',
          },
          edition(2, 'audiobook'),
          edition(3, 'audiobook', MediaStatus.PENDING),
        ],
        ebook: [],
      },
      preferredEditions: { audiobook: 2 },
      audioChoices: [
        {
          asin: 'B0LINKED',
          title: 'Audible',
          authors: [],
          narrators: [],
          status: MediaStatus.AVAILABLE,
        },
      ],
    });

    assert.deepEqual(groups[0].editions.map(getOptionId), ['B0LINKED', '3']);
  });

  it('omits empty formats for an ebook-only book', () => {
    const groups = groupEditions({
      editions: { audiobook: [], ebook: [edition(3, 'ebook')] },
      preferredEditions: {},
    });

    assert.deepEqual(
      groups.map((group) => group.format),
      ['ebook']
    );
  });

  it('keeps the original order when there is no preferred edition', () => {
    const groups = groupEditions({
      editions: {
        audiobook: [edition(5, 'audiobook'), edition(4, 'audiobook')],
        ebook: [],
      },
      preferredEditions: { audiobook: null },
    });

    assert.deepEqual(groups[0].editions.map(getOptionId), ['5', '4']);
  });
});

const choice = (
  asin: string,
  ratingsCount: number,
  extra: Partial<BookAudioChoice> = {}
): BookAudioChoice => ({
  asin,
  title: 'Book',
  authors: [],
  narrators: [],
  rating: 4.5,
  ratingsCount,
  titleMatch: true,
  ...extra,
});

describe('getEditionPreviews', () => {
  const ebook = (
    id: number,
    usersCount: number,
    language: string | null,
    status?: MediaStatus
  ): BookEdition => ({ ...edition(id, 'ebook', status), usersCount, language });
  const ids = (editions: Parameters<typeof getOptionId>[0][]) =>
    editions.map(getOptionId);

  it('leaves physical editions out', () => {
    const previews = getEditionPreviews({
      editions: {
        audiobook: [],
        ebook: [edition(1, 'ebook')],
        physical: [edition(2, 'physical')],
      },
      preferredEditions: {},
    });

    assert.deepEqual(
      previews.map((group) => group.format),
      ['ebook']
    );
  });

  it('starts with the preferred ebook, then the most read in its language', () => {
    const [group] = getEditionPreviews({
      editions: {
        audiobook: [],
        ebook: [
          ebook(1, 900, 'spa'),
          ebook(2, 5, 'eng'),
          ebook(3, 50, 'eng'),
          ebook(4, 10, 'eng'),
          ebook(5, 70, 'eng'),
          ebook(6, 1, null),
        ],
      },
      preferredEditions: { ebook: 4 },
    });

    assert.deepEqual(ids(group.preview), ['4', '5', '3']);
    assert.deepEqual(ids(group.more), ['1', '2', '6']);
  });

  it('always lists requested and available editions, even past the limit', () => {
    const [group] = getEditionPreviews({
      editions: {
        audiobook: [],
        ebook: [
          ebook(1, 90, 'eng'),
          ebook(2, 4, 'spa', MediaStatus.AVAILABLE),
          ebook(3, 3, 'eng', MediaStatus.PENDING),
          ebook(4, 2, 'eng', MediaStatus.PROCESSING),
          ebook(5, 1, 'eng', MediaStatus.AVAILABLE),
        ],
      },
      preferredEditions: { ebook: 1 },
    });

    assert.deepEqual(ids(group.preview), ['2', '3', '4', '5']);
    assert.deepEqual(ids(group.more), ['1']);
  });

  it('lists the most rated Audible choices first', () => {
    const [group] = getEditionPreviews({
      editions: { audiobook: [], ebook: [] },
      preferredEditions: {},
      audioChoices: [
        choice('B0NEW', 3),
        choice('B0TOP', 900),
        choice('B0MID', 40),
        choice('B0NONE', 0, { rating: null }),
      ],
    });

    assert.deepEqual(ids(group.preview), ['B0TOP', 'B0MID', 'B0NEW']);
    assert.deepEqual(ids(group.more), ['B0NONE']);
  });

  it('keeps short lists whole', () => {
    const [group] = getEditionPreviews({
      editions: { audiobook: [], ebook: [edition(1, 'ebook')] },
      preferredEditions: {},
    });

    assert.deepEqual(ids(group.preview), ['1']);
    assert.deepEqual(group.more, []);
  });
});

describe('getTopRatedChoice', () => {
  it('picks the choice with the most ratings, not the best score', () => {
    assert.equal(
      getTopRatedChoice([
        choice('B0FEW', 6, { rating: 4.9 }),
        choice('B0MANY', 67050, { rating: 4.8 }),
      ])?.asin,
      'B0MANY'
    );
  });

  it('ignores other titles and unrated choices', () => {
    assert.equal(
      getTopRatedChoice([
        choice('B0OTHER', 500, { titleMatch: false }),
        choice('B0UNRATED', 0, { rating: null }),
      ]),
      undefined
    );
    assert.equal(getTopRatedChoice(undefined), undefined);
  });
});

describe('isPreferredEdition', () => {
  it('only matches the preferred edition of its own format', () => {
    const preferredEditions = { audiobook: 2, ebook: 3 };

    assert.equal(
      isPreferredEdition({ preferredEditions }, edition(2, 'audiobook')),
      true
    );
    assert.equal(
      isPreferredEdition({ preferredEditions }, edition(2, 'ebook')),
      false
    );
    assert.equal(
      isPreferredEdition({ preferredEditions }, edition(2, 'physical')),
      false
    );
  });
});

describe('getFormatStatus', () => {
  it('returns undefined when nothing was requested', () => {
    assert.equal(getFormatStatus([edition(1, 'ebook')]), undefined);
    assert.equal(
      getFormatStatus([edition(1, 'ebook', MediaStatus.UNKNOWN)]),
      undefined
    );
  });

  it('returns the most advanced status', () => {
    assert.equal(
      getFormatStatus([
        edition(1, 'audiobook', MediaStatus.PENDING),
        edition(2, 'audiobook', MediaStatus.AVAILABLE),
        edition(3, 'audiobook', MediaStatus.PROCESSING),
      ]),
      MediaStatus.AVAILABLE
    );
    assert.equal(
      getFormatStatus([
        edition(1, 'audiobook', MediaStatus.PENDING),
        edition(2, 'audiobook', MediaStatus.PROCESSING),
      ]),
      MediaStatus.PROCESSING
    );
  });
});

describe('formatting helpers', () => {
  it('shows fractional series positions as given', () => {
    assert.equal(formatSeriesPosition(3.5), '3.5');
    assert.equal(formatSeriesPosition(1), '1');
    assert.equal(formatSeriesPosition(0.5), '0.5');
  });

  it('splits runtimes into hours and minutes', () => {
    assert.deepEqual(getRuntimeParts(3600 * 11 + 60 * 24), {
      hours: 11,
      minutes: 24,
    });
    assert.deepEqual(getRuntimeParts(45 * 60), { hours: 0, minutes: 45 });
    assert.equal(getRuntimeParts(null), undefined);
    assert.equal(getRuntimeParts(0), undefined);
  });

  it('describes author lifespans', () => {
    assert.deepEqual(getLifespan({ bornYear: 1948, deathYear: null }), {
      born: 1948,
    });
    assert.deepEqual(getLifespan({ bornYear: 1900, deathYear: 1980 }), {
      born: 1900,
      died: 1980,
    });
    assert.deepEqual(getLifespan({}), {});
  });

  it('formats ratings to one decimal and hides empty ones', () => {
    assert.equal(formatRating(4.2567), '4.3');
    assert.equal(formatRating(null), undefined);
    assert.equal(formatRating(0), undefined);
  });

  it('detects books with no requestable format', () => {
    assert.equal(
      hasRequestableFormat({ editions: { audiobook: [], ebook: [] } }),
      false
    );
    assert.equal(
      hasRequestableFormat({
        editions: { audiobook: [], ebook: [edition(1, 'ebook')] },
      }),
      true
    );
  });
});
