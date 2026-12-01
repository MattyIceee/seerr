import assert from 'node:assert/strict';
import { describe, it, mock } from 'node:test';

import {
  refreshBookStatus,
  rollupBookStatus,
  type RollupEdition,
} from '@server/books/lib/status';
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
import { setupTestDb } from '@server/test/db';

mock.method(MediaRequest, 'sendNotification', async () => undefined);

setupTestDb();

type Format = 'audiobook' | 'ebook';
const A = MediaStatus.AVAILABLE;
const U = MediaStatus.UNKNOWN;
const S = MediaRequestStatus;
const ed = (
  format: Format,
  status: MediaStatus,
  id = format === 'audiobook' ? 1 : 2
): RollupEdition => ({ format, hardcoverEditionId: id, status });

describe('rollupBookStatus', () => {
  const cases: {
    name: string;
    editions: RollupEdition[];
    requested: Format[];
    requests?: MediaRequestStatus[];
    expected: MediaStatus;
  }[] = [
    { name: 'nothing', editions: [], requested: [], expected: U },
    {
      name: 'no requests, unavailable editions',
      editions: [ed('audiobook', U)],
      requested: [],
      expected: U,
    },
    {
      name: 'no requests, any edition available',
      editions: [ed('audiobook', U), ed('ebook', A)],
      requested: [],
      expected: A,
    },
    {
      name: 'ebook-only book with only ebook requested',
      editions: [ed('ebook', A)],
      requested: ['ebook'],
      expected: A,
    },
    {
      name: 'both requested, both available',
      editions: [ed('audiobook', A), ed('ebook', A)],
      requested: ['audiobook', 'ebook'],
      expected: A,
    },
    {
      name: 'only the requested format needs to be available',
      editions: [ed('audiobook', A), ed('ebook', U)],
      requested: ['audiobook'],
      expected: A,
    },
    {
      name: 'both requested, one available',
      editions: [ed('audiobook', A), ed('ebook', U)],
      requested: ['audiobook', 'ebook'],
      expected: MediaStatus.PARTIALLY_AVAILABLE,
    },
    {
      name: 'two editions of a format, one available',
      editions: [ed('audiobook', A, 1), ed('audiobook', U, 3)],
      requested: ['audiobook'],
      expected: A,
    },
    {
      name: 'requested format unavailable, other format available',
      editions: [ed('audiobook', U), ed('ebook', A)],
      requested: ['audiobook'],
      expected: MediaStatus.PENDING,
    },
    {
      name: 'approved request, nothing available',
      editions: [ed('audiobook', U)],
      requested: ['audiobook'],
      requests: [S.APPROVED],
      expected: MediaStatus.PROCESSING,
    },
    {
      name: 'processing edition, nothing available',
      editions: [ed('audiobook', MediaStatus.PROCESSING)],
      requested: ['audiobook'],
      requests: [S.PENDING],
      expected: MediaStatus.PROCESSING,
    },
    {
      name: 'pending request, nothing available',
      editions: [ed('audiobook', U)],
      requested: ['audiobook'],
      requests: [S.PENDING],
      expected: MediaStatus.PENDING,
    },
    {
      name: 'approved wins over pending',
      editions: [ed('audiobook', U), ed('ebook', U)],
      requested: ['audiobook', 'ebook'],
      requests: [S.PENDING, S.APPROVED],
      expected: MediaStatus.PROCESSING,
    },
    {
      name: 'failed request only',
      editions: [ed('audiobook', U)],
      requested: ['audiobook'],
      requests: [S.FAILED],
      expected: U,
    },
    {
      name: 'requested without request statuses',
      editions: [],
      requested: ['ebook'],
      expected: MediaStatus.PENDING,
    },
  ];

  for (const c of cases) {
    it(c.name, () => {
      assert.equal(
        rollupBookStatus(c.editions, c.requested, c.requests),
        c.expected
      );
    });
  }
});

describe('refreshBookStatus', () => {
  const seed = async (
    mediaStatus: MediaStatus,
    editionStatuses: [Format, MediaStatus][],
    requests: [Format, MediaRequestStatus][]
  ) => {
    const user = await getRepository(User).save(
      new User({ email: 'rollup@seerr.dev', avatar: '' })
    );
    const media = await getRepository(Media).save(
      new Media({
        mediaType: MediaType.BOOK,
        hardcoverId: 4242,
        status: mediaStatus,
      })
    );
    let id = 10;
    for (const [format, status] of editionStatuses) {
      await getRepository(Edition).save(
        new Edition({
          media: Promise.resolve(media),
          hardcoverEditionId: id++,
          format,
          status,
        })
      );
    }
    const request = await getRepository(MediaRequest).save(
      new MediaRequest({
        type: MediaType.BOOK,
        media,
        requestedBy: user,
        status: MediaRequestStatus.APPROVED,
        is4k: false,
      })
    );
    for (const [format, status] of requests) {
      await getRepository(EditionRequest).save(
        new EditionRequest({ request, format, status })
      );
    }
    return media;
  };
  const reload = async (id: number) =>
    (await getRepository(Media).findOneByOrFail({ id })).status;

  it('saves the rolled up status', async () => {
    const media = await seed(
      MediaStatus.PENDING,
      [
        ['audiobook', A],
        ['ebook', U],
      ],
      [
        ['audiobook', S.APPROVED],
        ['ebook', S.APPROVED],
      ]
    );
    await refreshBookStatus(media.id);
    assert.equal(await reload(media.id), MediaStatus.PARTIALLY_AVAILABLE);
  });

  it('ignores declined edition requests', async () => {
    const media = await seed(
      MediaStatus.PENDING,
      [
        ['audiobook', A],
        ['ebook', U],
      ],
      [
        ['audiobook', S.APPROVED],
        ['ebook', S.DECLINED],
      ]
    );
    await refreshBookStatus(media.id);
    assert.equal(await reload(media.id), A);
  });

  it('resets to unknown when every request was declined', async () => {
    const media = await seed(
      MediaStatus.PENDING,
      [['audiobook', U]],
      [['audiobook', S.DECLINED]]
    );
    await refreshBookStatus(media.id);
    assert.equal(await reload(media.id), U);
  });

  it('leaves blocklisted media alone', async () => {
    const media = await seed(
      MediaStatus.PENDING,
      [['audiobook', A]],
      [['audiobook', S.APPROVED]]
    );
    // set after seeding: saving requests and editions can change media status
    await getRepository(Media).update(media.id, {
      status: MediaStatus.BLOCKLISTED,
    });
    await refreshBookStatus(media.id);
    assert.equal(await reload(media.id), MediaStatus.BLOCKLISTED);
  });

  it('ignores movie media', async () => {
    const movie = await getRepository(Media).save(
      new Media({
        mediaType: MediaType.MOVIE,
        tmdbId: 99,
        status: MediaStatus.AVAILABLE,
      })
    );
    await refreshBookStatus(movie.id);
    assert.equal(await reload(movie.id), MediaStatus.AVAILABLE);
  });
});
