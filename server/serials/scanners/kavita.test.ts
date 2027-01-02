import type {
  KavitaLibrary,
  KavitaSeries,
  KavitaVolume,
} from '@server/books/api/kavita';
import { MediaStatus, MediaType } from '@server/constants/media';
import { getRepository } from '@server/datasource';
import Media from '@server/entity/Media';
import MediaUnit from '@server/entity/serials/MediaUnit';
import { getSettings } from '@server/lib/settings';
import { setupTestDb } from '@server/test/db';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';

import KavitaSerialsScanner, {
  isEditionFolder,
  parseSerialToken,
  serialTokenFromLinks,
  unitsFromVolumes,
  type KavitaSerialsClients,
} from './kavita';

setupTestDb();

const settings = getSettings();
const original = {
  books: structuredClone(settings.books),
  serials: structuredClone(settings.serials),
};

beforeEach(() => {
  settings.books = {
    ...structuredClone(original.books),
    scriptorium: { ...original.books.scriptorium, url: 'http://scriptorium' },
  };
  settings.serials = {
    ...structuredClone(original.serials),
    mangaEnabled: true,
    comicsEnabled: true,
  };
});

afterEach(() => {
  settings.books = structuredClone(original.books);
  settings.serials = structuredClone(original.serials);
});

const NONE = -100000;
const chapter = (id: number, minNumber: number, isSpecial = false) => ({
  id,
  minNumber,
  maxNumber: minNumber,
  isSpecial,
});
const volume = (
  id: number,
  minNumber: number,
  chapters = [chapter(id * 10, NONE)]
): KavitaVolume => ({
  id,
  seriesId: 1,
  minNumber,
  name: String(minNumber),
  chapters,
});

describe('Kavita serials scanner', () => {
  it("reads Thoth's folder tokens", () => {
    assert.deepEqual(parseSerialToken('/data/manga/One Piece [mb-377]'), {
      externalSource: 'mangabaka',
      externalId: '377',
    });
    assert.deepEqual(
      parseSerialToken('/comics/Absolute Batman (2024) [cv-160294]/'),
      { externalSource: 'comicvine', externalId: '160294' }
    );
    assert.equal(
      parseSerialToken('/manga/One Piece [mb-377]/extras'),
      undefined
    );
    assert.equal(parseSerialToken('/manga/Berserk'), undefined);
  });

  it("never counts an edition folder's files as Standard units", () => {
    assert.equal(
      isEditionFolder({
        folderPath: '/manga/Vagabond (VIZBIG Edition) [mb-377][ed-5521]',
        lowestFolderPath: null,
      } as unknown as KavitaSeries),
      true
    );
    assert.equal(
      isEditionFolder({
        folderPath: '/manga',
        lowestFolderPath: '/manga/One Piece (Colour) [mb-377][ed-thoth-12]/',
      } as unknown as KavitaSeries),
      true
    );
    assert.equal(
      isEditionFolder({
        folderPath: '/manga/Vagabond [mb-377]',
        lowestFolderPath: '/manga/Vagabond [mb-377]',
      } as unknown as KavitaSeries),
      false
    );
  });

  it('turns volumes into units, loose chapters into one range, and comic chapters into issues', () => {
    const volumes = [
      volume(1, 1),
      volume(2, 2),
      volume(3, 10.5),
      volume(9, NONE, [
        chapter(1, 1180),
        chapter(2, 1191),
        chapter(3, 0, true),
      ]),
    ];
    assert.deepEqual(unitsFromVolumes(volumes, false), [
      { kind: 'volume', number: '1' },
      { kind: 'volume', number: '2' },
      { kind: 'volume', number: '10.5' },
      { kind: 'chapter', number: '1180-1191' },
    ]);
    assert.deepEqual(
      unitsFromVolumes(
        [volume(9, NONE, [chapter(1, 1), chapter(2, 2), chapter(3, 2)])],
        true
      ),
      [
        { kind: 'issue', number: '1' },
        { kind: 'issue', number: '2' },
      ]
    );
  });

  it('reads MangaBaka and ComicVine links from ComicInfo Web', () => {
    const linked = (webLinks: string) => [
      { ...volume(1, 1), chapters: [{ ...chapter(1, NONE), webLinks }] },
    ];
    assert.deepEqual(
      serialTokenFromLinks(
        linked('https://mangabaka.org/manga/377,https://anilist.co/manga/30013')
      ),
      { externalSource: 'mangabaka', externalId: '377' }
    );
    assert.deepEqual(
      serialTokenFromLinks(
        linked('https://comicvine.gamespot.com/volume/4050-160294/')
      ),
      { externalSource: 'comicvine', externalId: '160294' }
    );
    assert.equal(
      serialTokenFromLinks(linked('https://anilist.co/manga/30013')),
      undefined
    );
  });

  it('adds every identified series, stores its units and marks it available only when complete', async () => {
    const media = getRepository(Media);
    const onePiece = await media.save(
      new Media({
        mediaType: MediaType.MANGA,
        externalSource: 'mangabaka',
        externalId: '377',
      })
    );
    const batman = await media.save(
      new Media({
        mediaType: MediaType.COMIC,
        externalSource: 'comicvine',
        externalId: '160294',
        status: MediaStatus.AVAILABLE,
      })
    );
    await getRepository(MediaUnit).save(
      new MediaUnit({
        media: onePiece,
        kind: 'volume',
        number: '99',
        status: MediaStatus.AVAILABLE,
      })
    );

    const libraries: KavitaLibrary[] = [
      { id: 1, name: 'Manga', type: 0 },
      { id: 2, name: 'Books', type: 2 },
      { id: 3, name: 'Comics', type: 1 },
    ];
    const series: Record<number, KavitaSeries[]> = {
      1: [
        {
          id: 11,
          name: 'One Piece',
          libraryId: 1,
          folderPath: '/data/manga/One Piece [mb-377]',
        },
        {
          id: 12,
          name: 'Untracked',
          libraryId: 1,
          folderPath: '/data/manga/Untracked [mb-5]',
        },
        {
          id: 13,
          name: 'Berserk',
          libraryId: 1,
          folderPath: '/data/manga/Berserk',
        },
        {
          id: 14,
          name: 'Vagabond',
          libraryId: 1,
          folderPath: '/data/manga/Vagabond',
        },
      ],
      3: [
        {
          id: 31,
          name: 'Absolute Batman',
          libraryId: 3,
          folderPath: null,
          lowestFolderPath: '/data/comics/Absolute Batman (2024) [cv-160294]',
        },
      ],
    };
    const volumes: Record<number, KavitaVolume[]> = {
      11: [volume(1, 1), volume(2, 2)],
      12: [volume(1, 1)],
      14: [
        {
          ...volume(1, 1),
          chapters: [
            { ...chapter(10, NONE), webLinks: 'https://mangabaka.org/manga/9' },
          ],
        },
      ],
      31: [volume(5, NONE, [chapter(1, 1), chapter(2, 2)])],
    };
    const released: Record<number, number[]> = {
      377: [1, 2, 3],
      5: [1],
      9: [1],
    };
    const asked: number[] = [];
    const clients: KavitaSerialsClients = {
      kavita: {
        getLibraries: async () => libraries,
        getLibrarySeries: async (libraryId: number) => {
          if (libraryId === 2) {
            throw new Error('the book library is never read');
          }
          return series[libraryId] ?? [];
        },
        getVolumes: async (seriesId: number) => {
          asked.push(seriesId);
          return volumes[seriesId] ?? [];
        },
      },
      scriptorium: {
        getMangaVolumes: async (id: number) => ({
          mode: 'volumes' as const,
          volumes: (released[id] ?? []).map((number) => ({ volume: number })),
        }),
        getComicIssues: async () => ({
          issues: [{ number: '1' }, { number: '2' }],
        }),
      },
    };

    await new KavitaSerialsScanner().run(clients);

    // Berserk has no token, so its files are read for a link, and skipped.
    assert.deepEqual(asked, [11, 12, 13, 14, 31]);
    const units = await getRepository(MediaUnit).find({
      relations: { media: true },
      order: { id: 'ASC' },
    });
    assert.deepEqual(
      units.map((unit) => [unit.media.id, unit.kind, unit.number, unit.status]),
      [
        [onePiece.id, 'volume', '1', MediaStatus.AVAILABLE],
        [onePiece.id, 'volume', '2', MediaStatus.AVAILABLE],
        [3, 'volume', '1', MediaStatus.AVAILABLE],
        [4, 'volume', '1', MediaStatus.AVAILABLE],
        [batman.id, 'issue', '1', MediaStatus.AVAILABLE],
        [batman.id, 'issue', '2', MediaStatus.AVAILABLE],
      ]
    );
    const statuses = async () =>
      (await media.find({ order: { id: 'ASC' } })).map((item) => [
        item.mediaType,
        item.externalId,
        item.status,
      ]);
    // One Piece lacks volume 3; the two series nobody requested are added, like Plex's scan does for TV.
    assert.deepEqual(await statuses(), [
      [MediaType.MANGA, '377', MediaStatus.PARTIALLY_AVAILABLE],
      [MediaType.COMIC, '160294', MediaStatus.AVAILABLE],
      [MediaType.MANGA, '5', MediaStatus.AVAILABLE],
      [MediaType.MANGA, '9', MediaStatus.AVAILABLE],
    ]);

    // A second run changes nothing...
    await new KavitaSerialsScanner().run(clients);
    assert.equal(await getRepository(MediaUnit).count(), 6);
    assert.equal(await media.count(), 4);

    // ...until a new volume comes out.
    released[9] = [1, 2];
    await new KavitaSerialsScanner().run(clients);
    assert.deepEqual((await statuses())[3], [
      MediaType.MANGA,
      '9',
      MediaStatus.PARTIALLY_AVAILABLE,
    ]);
  });

  it('does nothing while both sections are off', async () => {
    settings.serials = {
      ...settings.serials,
      mangaEnabled: false,
      comicsEnabled: false,
    };
    let called = false;
    await new KavitaSerialsScanner().run({
      kavita: {
        getLibraries: async () => {
          called = true;
          return [];
        },
        getLibrarySeries: async () => [],
        getVolumes: async () => [],
      },
    });
    assert.equal(called, false);
  });
});
