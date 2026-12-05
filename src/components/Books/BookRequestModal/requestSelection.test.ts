import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import type { BookDetails, BookEdition } from '@server/books/interfaces/book';
import { MediaRequestStatus, MediaStatus } from '@server/constants/media';

import {
  buildRequestBody,
  getDefaultEdition,
  getInitialSelection,
  getRequestableFormats,
  getSelectableEditions,
  getSelectedFormats,
  getSelectionFromEditionRequests,
  hasActiveRequest,
  hasSelectableEdition,
  isAudioChoice,
  isEditionTaken,
  isQuotaBlocking,
  releaseOwnEditions,
  toggleEdition,
  toggleFormat,
  type FormatSelection,
} from './requestSelection';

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

const bothFormats = {
  editions: {
    audiobook: [edition(1, 'audiobook'), edition(2, 'audiobook')],
    ebook: [edition(3, 'ebook')],
  },
  preferredEditions: { audiobook: 2, ebook: 3 },
};

const ADMIN = { permissions: 2, permissionsExt: 0 };
const EBOOK_ONLY = { permissions: 0, permissionsExt: 2 };
const AUDIOBOOK_ONLY = { permissions: 0, permissionsExt: 1 };
const NO_BOOKS = { permissions: 0, permissionsExt: 0 };

const empty: FormatSelection = { audiobook: [], ebook: [] };

describe('edition availability', () => {
  it('treats requested and available editions as taken', () => {
    for (const status of [
      MediaStatus.PENDING,
      MediaStatus.PROCESSING,
      MediaStatus.PARTIALLY_AVAILABLE,
      MediaStatus.AVAILABLE,
    ]) {
      assert.equal(isEditionTaken({ status }), true);
    }

    assert.equal(isEditionTaken({}), false);
    assert.equal(isEditionTaken({ status: MediaStatus.UNKNOWN }), false);
    assert.equal(isEditionTaken({ status: MediaStatus.DELETED }), false);
  });

  it('keeps a format selectable while it has other editions', () => {
    const book = {
      ...bothFormats,
      editions: {
        ...bothFormats.editions,
        audiobook: [
          edition(1, 'audiobook'),
          edition(2, 'audiobook', MediaStatus.AVAILABLE),
        ],
      },
    };

    assert.deepEqual(
      getSelectableEditions(book, 'audiobook').map((e) =>
        'id' in e ? e.id : e.asin
      ),
      [1]
    );
    // The preferred edition (2) is taken, so the default falls back.
    const defaultEdition = getDefaultEdition(book, 'audiobook');
    assert.equal(
      defaultEdition && 'id' in defaultEdition ? defaultEdition.id : undefined,
      1
    );
  });

  it('has no default edition once every edition is taken', () => {
    const book = {
      editions: {
        audiobook: [edition(1, 'audiobook', MediaStatus.PENDING)],
        ebook: [],
      },
      preferredEditions: { audiobook: 1 },
    };

    assert.equal(getDefaultEdition(book, 'audiobook'), undefined);
    assert.equal(hasSelectableEdition(book, ADMIN), false);
  });
});

describe('getRequestableFormats', () => {
  it('offers both formats to a user allowed both', () => {
    assert.deepEqual(getRequestableFormats(bothFormats, ADMIN), [
      'audiobook',
      'ebook',
    ]);
  });

  it('offers only ebooks to a user allowed only ebooks', () => {
    assert.deepEqual(getRequestableFormats(bothFormats, EBOOK_ONLY), ['ebook']);
    assert.deepEqual(getRequestableFormats(bothFormats, AUDIOBOOK_ONLY), [
      'audiobook',
    ]);
    assert.deepEqual(getRequestableFormats(bothFormats, NO_BOOKS), []);
  });

  it('skips formats the book has no editions for', () => {
    assert.deepEqual(
      getRequestableFormats(
        {
          editions: { audiobook: [], ebook: [edition(3, 'ebook')] },
          preferredEditions: {},
        },
        ADMIN
      ),
      ['ebook']
    );
  });
});

describe('selection', () => {
  it('starts with the preferred edition of untouched formats checked', () => {
    assert.deepEqual(getInitialSelection(bothFormats, ['audiobook', 'ebook']), {
      audiobook: ['2'],
      ebook: ['3'],
    });
  });

  it('starts with already requested formats unchecked', () => {
    const book = {
      ...bothFormats,
      editions: {
        ...bothFormats.editions,
        audiobook: [
          edition(1, 'audiobook'),
          edition(2, 'audiobook', MediaStatus.PENDING),
        ],
      },
    };

    assert.deepEqual(getInitialSelection(book, ['audiobook', 'ebook']), {
      audiobook: [],
      ebook: ['3'],
    });
  });

  it('only selects the formats the user may request', () => {
    assert.deepEqual(getInitialSelection(bothFormats, ['ebook']), {
      audiobook: [],
      ebook: ['3'],
    });
  });

  it('toggles a format on with its default edition and off again', () => {
    const on = toggleFormat(empty, bothFormats, 'audiobook');
    assert.deepEqual(on, { audiobook: ['2'], ebook: [] });
    assert.deepEqual(toggleFormat(on, bothFormats, 'audiobook'), empty);
  });

  it('picks several editions of one format', () => {
    let selection = toggleEdition(empty, 'audiobook', '1');
    selection = toggleEdition(selection, 'audiobook', '2');
    assert.deepEqual(selection.audiobook, ['1', '2']);

    selection = toggleEdition(selection, 'audiobook', '1');
    assert.deepEqual(selection.audiobook, ['2']);
    assert.deepEqual(getSelectedFormats(selection), ['audiobook']);
  });
});

describe('buildRequestBody', () => {
  it('treats a Hardcover edition with a null asin as an edition, not an Audible choice', () => {
    const ebook = {
      id: 31194231,
      format: 'ebook',
      asin: null,
      title: 'The Little Engine That Could',
    } as unknown as BookEdition;
    const book = {
      editions: { audiobook: [], ebook: [ebook] },
      preferredEditions: { ebook: 31194231 },
      audioChoices: [
        {
          asin: 'B0HFZR4FC9',
          title: 'The Little Engine That Could',
          authors: [],
          narrators: [],
        },
      ],
    } as unknown as BookDetails;

    assert.equal(isAudioChoice(ebook), false);
    const selection = getInitialSelection(book, ['audiobook', 'ebook']);
    assert.deepEqual(selection.ebook, ['31194231']);
    assert.deepEqual(buildRequestBody(367985, selection, book).editions, [
      { format: 'audiobook', asin: 'B0HFZR4FC9' },
      { format: 'ebook', hardcoverEditionId: 31194231 },
    ]);
  });

  it('drops edition ids the API would reject', () => {
    assert.deepEqual(
      buildRequestBody(7, { audiobook: [], ebook: ['null', '0', '3'] })
        .editions,
      [{ format: 'ebook', hardcoverEditionId: 3 }]
    );
  });

  it('sends one entry per picked edition', () => {
    assert.deepEqual(
      buildRequestBody(123, { audiobook: ['1', '2'], ebook: ['3'] }),
      {
        hardcoverId: 123,
        editions: [
          { format: 'audiobook', hardcoverEditionId: 1 },
          { format: 'audiobook', hardcoverEditionId: 2 },
          { format: 'ebook', hardcoverEditionId: 3 },
        ],
      }
    );
  });

  it('sends a single format on its own', () => {
    assert.deepEqual(buildRequestBody(7, { audiobook: [], ebook: ['3'] }), {
      hardcoverId: 7,
      editions: [{ format: 'ebook', hardcoverEditionId: 3 }],
    });
  });

  it('sends nothing when no edition is picked', () => {
    assert.deepEqual(buildRequestBody(7, empty).editions, []);
  });
});

describe('quota', () => {
  const bookWithRequest = (
    userId: number,
    status: MediaRequestStatus
  ): Pick<BookDetails, 'mediaInfo'> => ({
    mediaInfo: {
      requests: [{ requestedBy: { id: userId }, status }],
    } as unknown as BookDetails['mediaInfo'],
  });

  it('blocks a new request when the quota is exhausted', () => {
    assert.equal(isQuotaBlocking({ restricted: true }, {}, 5), true);
  });

  it('does not block when quota remains or is unlimited', () => {
    assert.equal(isQuotaBlocking({ restricted: false }, {}, 5), false);
    assert.equal(isQuotaBlocking(undefined, {}, 5), false);
  });

  it('allows adding editions to an existing request', () => {
    const book = bookWithRequest(5, MediaRequestStatus.PENDING);

    assert.equal(hasActiveRequest(book, 5), true);
    assert.equal(isQuotaBlocking({ restricted: true }, book, 5), false);
  });

  it('ignores declined requests and other users requests', () => {
    assert.equal(
      hasActiveRequest(bookWithRequest(5, MediaRequestStatus.DECLINED), 5),
      false
    );
    assert.equal(
      hasActiveRequest(bookWithRequest(6, MediaRequestStatus.APPROVED), 5),
      false
    );
  });
});

describe('audible choices', () => {
  const bookWithChoices = {
    editions: {
      audiobook: [
        {
          ...edition(10, 'audiobook'),
          asin: 'B0OLD',
          narrators: ['Old Narrator'],
        },
      ],
      ebook: [],
    },
    preferredEditions: { audiobook: 10 },
    audioChoices: [
      {
        asin: 'B0NEW',
        title: 'New Audio',
        authors: ['Author'],
        narrators: ['Narrator'],
        hardcoverEditionId: 10,
        status: MediaStatus.AVAILABLE,
      },
      {
        asin: 'B0FREE',
        title: 'Free Audio',
        authors: ['Author'],
        narrators: ['Narrator'],
      },
    ],
  } as unknown as BookDetails;

  it('prefers audible choices and preselects the first free choice', () => {
    assert.deepEqual(
      getSelectableEditions(bookWithChoices, 'audiobook').map((o) =>
        'asin' in o ? o.asin : o.id
      ),
      ['B0FREE']
    );
    assert.deepEqual(getInitialSelection(bookWithChoices, ['audiobook']), {
      audiobook: ['B0FREE'],
      ebook: [],
    });
  });

  it('builds an audiobook request body with asin', () => {
    assert.deepEqual(
      buildRequestBody(
        123,
        { audiobook: ['B0FREE'], ebook: [] },
        bookWithChoices
      ),
      {
        hardcoverId: 123,
        editions: [{ format: 'audiobook', asin: 'B0FREE' }],
      }
    );
  });
});

describe('editing a request', () => {
  it('maps edition requests back to option ids', () => {
    assert.deepEqual(
      getSelectionFromEditionRequests([
        { format: 'audiobook', hardcoverEditionId: 11, asin: null },
        { format: 'audiobook', hardcoverEditionId: null, asin: 'B0AAA' },
        { format: 'ebook', hardcoverEditionId: 21, asin: null },
      ]),
      { audiobook: ['11', 'B0AAA'], ebook: ['21'] }
    );
  });

  it('uses the ASIN when the book offers that Audible choice', () => {
    const choices = [
      {
        asin: 'B0CHOICE',
        title: 'Choice',
        authors: [],
        narrators: [],
        hardcoverEditionId: 12,
      },
    ];

    assert.deepEqual(
      getSelectionFromEditionRequests(
        [
          {
            format: 'audiobook',
            hardcoverEditionId: 12,
            asin: 'B0CHOICE',
          },
          { format: 'audiobook', hardcoverEditionId: 11, asin: 'B0OTHER' },
        ],
        { audioChoices: choices }
      ),
      { audiobook: ['B0CHOICE', '11'], ebook: [] }
    );
  });

  it('frees only the editions the request holds', () => {
    const book = {
      editions: {
        audiobook: [
          edition(11, 'audiobook', MediaStatus.PENDING),
          edition(12, 'audiobook', MediaStatus.PENDING),
        ],
        ebook: [edition(21, 'ebook', MediaStatus.AVAILABLE)],
      },
      preferredEditions: {},
    } as unknown as BookDetails;
    const freed = releaseOwnEditions(book, {
      audiobook: ['11'],
      ebook: [],
    });

    assert.equal(isEditionTaken(freed.editions.audiobook[0]), false);
    assert.equal(isEditionTaken(freed.editions.audiobook[1]), true);
    assert.equal(isEditionTaken(freed.editions.ebook[0]), true);
    assert.equal(isEditionTaken(book.editions.audiobook[0]), true);
  });
});
