import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { serialImageUrl } from './serialImage';

describe('serialImageUrl', () => {
  it('rewrites every allowlisted host to its proxy type when caching is on', () => {
    const cases: [string, string][] = [
      [
        'https://static.metron.cloud/media/issue/2021/01/21/xmen-103.jpg',
        '/imageproxy/metron/media/issue/2021/01/21/xmen-103.jpg',
      ],
      [
        'https://comicvine.gamespot.com/a/uploads/scale_small/0/3125/9714069-her1.jpg',
        '/imageproxy/comicvine/a/uploads/scale_small/0/3125/9714069-her1.jpg',
      ],
      [
        'https://cdn.mangabaka.dev/imgproxy/plain/x250@1/aHR0cHM6Ly9pbWFnZXM',
        '/imageproxy/mangabaka/imgproxy/plain/x250@1/aHR0cHM6Ly9pbWFnZXM',
      ],
      [
        'https://images.mangabaka.dev/5/6/a/0/ab1f/e51e1f413913',
        '/imageproxy/mangabaka-images/5/6/a/0/ab1f/e51e1f413913',
      ],
      [
        'https://cdn.mangabaka.org/plain/w300/aHR0cHM6Ly9pbWFnZXM.webp',
        '/imageproxy/mangabaka-org/plain/w300/aHR0cHM6Ly9pbWFnZXM.webp',
      ],
      [
        'https://s4.anilist.co/file/anilistcdn/media/manga/banner/30013-hbbRZqC5MjYh.jpg',
        '/imageproxy/anilist/file/anilistcdn/media/manga/banner/30013-hbbRZqC5MjYh.jpg',
      ],
    ];
    for (const [src, proxied] of cases) {
      assert.equal(serialImageUrl(src, true), proxied);
      assert.equal(serialImageUrl(src, false), src);
    }
  });

  it('passes other URLs through unchanged', () => {
    for (const src of [
      '/images/seerr_poster_not_found.png',
      'https://assets.hardcover.app/edition/1/cover.jpeg',
      'https://example.com/media/x.jpg',
      'https://static.metron.cloud.example.com/x.jpg',
      'http://static.metron.cloud/media/x.jpg',
      'https://static.metron.cloud:8443/media/x.jpg',
      'https://static.metron.cloud/media/x.jpg?size=2',
      'https://comicvine.gamespot.com/a/uploads/original/1/2/3-de%20titini.jpeg',
      'https://user@static.metron.cloud/media/x.jpg',
      'not a url',
    ]) {
      assert.equal(serialImageUrl(src, true), src, src);
    }
  });
});
