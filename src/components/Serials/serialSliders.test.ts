import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  builtInSerialListTitle,
  GENRE_FALLBACK_IMAGE,
  queryString,
  serialGenreCards,
  serialSliderQuery,
} from './serialSliders';

describe('serial sliders', () => {
  it('builds manga genre cards from covers, hiding genres without series', () => {
    const cards = serialGenreCards('manga', [
      {
        id: 39,
        name: 'Action',
        seriesCount: 33739,
        cover: { large: 'https://cdn.mangabaka.dev/a.jpg' },
      },
      { id: 180, name: 'Boys Love', seriesCount: 0, cover: null },
      { id: 4, name: 'Girls Love', seriesCount: 3077, cover: null },
    ]);
    assert.deepEqual(cards, [
      {
        id: 39,
        name: 'Action',
        image: 'https://cdn.mangabaka.dev/a.jpg',
        url: '/discover/manga?genre=39',
      },
      {
        id: 4,
        name: 'Girls Love',
        image: GENRE_FALLBACK_IMAGE,
        url: '/discover/manga?genre=4',
      },
    ]);
  });

  it('shows a comic genre card only once the mirror gives it enough series', () => {
    const cards = serialGenreCards('comics', [
      {
        id: 10,
        name: 'Super-Hero',
        seriesCount: 250,
        image: 'https://x/1.jpg',
      },
      { id: 11, name: 'Western', seriesCount: 3, image: 'https://x/2.jpg' },
    ]);
    assert.deepEqual(
      cards.map((card) => [card.name, card.url]),
      [['Super-Hero', '/discover/comics?genre=10&sort=recent']]
    );
  });

  it('titles built-in list sliders by their list', () => {
    assert.equal(builtInSerialListTitle('manga', null), 'trendingmanga');
    assert.equal(
      builtInSerialListTitle('manga', 'mangabaka-popular-novels'),
      'popularnovels'
    );
    assert.equal(
      builtInSerialListTitle('comics', 'metron-coming-soon'),
      'comingsooncomics'
    );
    assert.equal(builtInSerialListTitle('comics', 'unknown'), 'newcomics');
  });

  it('turns custom slider data into a discover query', () => {
    assert.deepEqual(serialSliderQuery('mangaTag', '30,39'), {
      media: 'manga',
      params: { tag: '30,39' },
    });
    const comics = serialSliderQuery('comicPublisher', '2');
    assert.equal(comics.media, 'comics');
    assert.equal(queryString(comics.params), 'publisherId=2&sort=recent');
    assert.equal(
      queryString(serialSliderQuery('comicGenre', '10').params),
      'genre=10&sort=recent'
    );
  });
});
