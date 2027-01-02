import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { MediaRequestStatus } from '@server/constants/media';
import type { SerialRequestInfo } from '@server/serials/lib/mediaInfo';
import {
  onePieceEditions,
  onePieceOmnibusVolumes,
  walkingDeadEditions,
} from '@server/serials/test/editionFixtures';
import {
  comicVolumeRows,
  contentsLabel,
  editionStatus,
  fromComicEdition,
  fromMangaEdition,
  groupEditions,
  mangaVolumeRows,
  requestableEditions,
  toEditionBody,
} from './editions';
import { takenUnits } from './requestUnits';

const request = (
  status: MediaRequestStatus,
  edition: string | null,
  units: { fromUnit?: string; toUnit?: string } = {}
): SerialRequestInfo => ({
  id: 1,
  status,
  createdAt: new Date(),
  requestedBy: { id: 1, displayName: 'x' },
  serialRequest: {
    unitKind: edition ? 'volume' : null,
    fromUnit: units.fromUnit ?? null,
    toUnit: units.toUnit ?? null,
    extraUnits: [],
    isLoose: false,
    edition: edition
      ? { sourceId: edition, name: edition, kind: 'omnibus', unitCount: null }
      : null,
  },
});

const comics = () => walkingDeadEditions().editions.map(fromComicEdition);
const manga = () =>
  onePieceEditions().editions.map((edition) => fromMangaEdition(377, edition));

describe('collected editions', () => {
  it('groups editions by kind, Standard first', () => {
    assert.deepEqual(
      groupEditions(manga()).map((group) => [
        group.kind,
        group.editions.map((edition) => edition.unitCount),
      ]),
      [
        ['standard', [114]],
        ['omnibus', [37]],
        ['box_set', [5]],
      ]
    );
    assert.deepEqual(
      groupEditions(comics()).map((group) => group.kind),
      ['tpb', 'compendium']
    );
  });

  it('shapes manga editions with a year, a note and their volumes URL', () => {
    const [, omnibus] = manga();
    assert.equal(omnibus.year, 2009);
    assert.equal(omnibus.note, '≈ 3 volumes each');
    assert.equal(
      omnibus.volumesUrl,
      '/api/v1/manga/series/377/editions/c-omnibus/volumes'
    );
  });

  it("leaves manga's Standard edition out of the picker and sends no edition for it", () => {
    const editions = manga();
    assert.deepEqual(
      requestableEditions(editions).map((edition) => edition.kind),
      ['omnibus', 'box_set']
    );
    assert.equal(toEditionBody(editions[0]), undefined);
    assert.equal(toEditionBody(undefined), undefined);
    assert.deepEqual(toEditionBody(editions[2]), {
      sourceId: 'c-box',
      name: 'Box Set',
      kind: 'box_set',
      unitCount: 5,
    });
    assert.equal(requestableEditions(comics()).length, 2);
  });

  it('labels what a comic volume collects, or nothing when contents are unknown', () => {
    const [tpb, compendium] = comics();
    assert.deepEqual(comicVolumeRows(tpb), [
      { unit: '1', detail: 'The Walking Dead (2003) #1–6' },
      { unit: '2', detail: 'The Walking Dead (2003) #7–12' },
      { unit: '19', detail: null },
    ]);
    assert.equal(compendium.source, 'metron');
    assert.equal(
      contentsLabel({
        number: '3',
        contents: [
          {
            seriesName: 'Absolute Carnage (2019)',
            thisSeries: true,
            numbers: [],
            ranges: [],
            label: '#1–5',
          },
          {
            seriesName: 'Venom (2018)',
            thisSeries: false,
            numbers: [],
            ranges: [],
            label: '#16–20',
          },
        ],
      }),
      '#1–5; Venom (2018) #16–20'
    );
    assert.equal(
      contentsLabel({ number: '4', contents: [], contentsKnown: false }),
      null
    );
  });

  it("turns a manga edition's counted, whole-numbered books into request rows", () => {
    const books = [
      ...onePieceOmnibusVolumes().volumes,
      { number: '1-5', countType: 'main' },
      { number: '0', countType: 'extra' },
    ];
    assert.deepEqual(mangaVolumeRows(books), [
      { unit: '1', detail: 'East Blue 1-2-3' },
      { unit: '2', detail: 'East Blue 4-5-6' },
    ]);
  });

  it("tracks each edition's request status apart from Standard's", () => {
    const requests = [
      request(MediaRequestStatus.COMPLETED, null),
      request(MediaRequestStatus.PENDING, 'c-omnibus'),
      request(MediaRequestStatus.APPROVED, 'c-omnibus', {
        fromUnit: '1',
        toUnit: '2',
      }),
      request(MediaRequestStatus.DECLINED, 'c-box'),
    ];
    assert.equal(
      editionStatus(requests, 'c-omnibus'),
      MediaRequestStatus.APPROVED
    );
    assert.equal(editionStatus(requests, 'c-box'), undefined);

    // Standard: the whole-series request covers it all; the omnibus' own requests don't.
    assert.equal(takenUnits(requests).all, true);
    const omnibus = takenUnits(requests, [], 'c-omnibus');
    assert.equal(omnibus.all, true, 'a whole-edition request covers it');
    const box = takenUnits(requests, [], 'c-box');
    assert.equal(box.all, false);
    assert.equal(box.has('1'), false);

    const partial = takenUnits(
      [
        requests[2],
        request(MediaRequestStatus.APPROVED, null, {
          fromUnit: '5',
          toUnit: '6',
        }),
      ],
      [],
      'c-omnibus'
    );
    assert.equal(partial.statusOf('2'), MediaRequestStatus.APPROVED);
    assert.equal(partial.has('5'), false);
  });
});
