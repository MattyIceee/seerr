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
  parseSerialToken,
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

  it('stores what Kavita holds for known series and marks them partially available', async () => {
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
      31: [volume(5, NONE, [chapter(1, 1), chapter(2, 2)])],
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
    };

    await new KavitaSerialsScanner().run(clients);

    assert.deepEqual(asked, [11, 31]);
    const units = await getRepository(MediaUnit).find({
      relations: { media: true },
      order: { id: 'ASC' },
    });
    assert.deepEqual(
      units.map((unit) => [unit.media.id, unit.kind, unit.number, unit.status]),
      [
        [onePiece.id, 'volume', '1', MediaStatus.AVAILABLE],
        [onePiece.id, 'volume', '2', MediaStatus.AVAILABLE],
        [batman.id, 'issue', '1', MediaStatus.AVAILABLE],
        [batman.id, 'issue', '2', MediaStatus.AVAILABLE],
      ]
    );
    assert.equal(
      (await media.findOneByOrFail({ id: onePiece.id })).status,
      MediaStatus.PARTIALLY_AVAILABLE
    );
    assert.equal(
      (await media.findOneByOrFail({ id: batman.id })).status,
      MediaStatus.AVAILABLE
    );

    // A second run changes nothing.
    await new KavitaSerialsScanner().run(clients);
    assert.equal(await getRepository(MediaUnit).count(), 4);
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
