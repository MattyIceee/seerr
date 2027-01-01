import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { MediaType } from '@server/constants/media';
import { issueMediaApi, issueMediaView } from './issueMedia';

describe('issue media', () => {
  it('reads each media type from its own detail API', () => {
    assert.equal(
      issueMediaApi({ mediaType: MediaType.TV, tmdbId: 1399 }),
      '/api/v1/tv/1399'
    );
    assert.equal(
      issueMediaApi({ mediaType: MediaType.BOOK, hardcoverId: 7 }),
      '/api/v1/book/7'
    );
    assert.equal(
      issueMediaApi({ mediaType: MediaType.MANGA, externalId: '377' }),
      '/api/v1/manga/377'
    );
    assert.equal(
      issueMediaApi({ mediaType: MediaType.COMIC, externalId: '160294' }),
      '/api/v1/comics/160294'
    );
    assert.equal(issueMediaApi({ mediaType: MediaType.BOOK }), null);
  });

  it('shows manga and comics with their cover, link and unit kind', () => {
    const manga = issueMediaView({ mediaType: MediaType.MANGA }, {
      id: 377,
      title: 'One Piece',
      year: 1997,
      cover: { large: 'https://img/op.jpg' },
      bannerImage: 'https://img/op-banner.jpg',
    } as never);
    assert.deepEqual(manga, {
      title: 'One Piece',
      year: '1997',
      poster: 'https://img/op.jpg',
      backdrop: 'https://img/op-banner.jpg',
      imageType: 'serial',
      href: '/manga/377',
      unitKind: 'volume',
    });
    const comic = issueMediaView({ mediaType: MediaType.COMIC }, {
      cvId: 160294,
      name: 'Absolute Batman',
      yearBegan: 2024,
      image: 'https://img/ab.jpg',
    } as never);
    assert.equal(comic.href, '/comics/160294');
    assert.equal(comic.unitKind, 'issue');
    assert.equal(comic.year, '2024');
  });
});
