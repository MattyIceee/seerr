import type {
  ComicEditionList,
  MangaEditionList,
  MangaEditionVolumes,
} from '@server/serials/api/scriptorium';

/**
 * Collected Editions fixtures (catalog plan §7), shaped like scriptorium's answers: The Walking Dead with GCD trades
 * (one volume whose contents GCD doesn't know) and a compendium only Metron lists; One Piece's Standard, Omnibus and
 * Box Set editions.
 */
export const walkingDeadEditions = (): ComicEditionList => ({
  cvId: 18166,
  source: 'gcd',
  complete: true,
  credits: [{ name: 'Grand Comics Database', url: 'https://www.comics.org' }],
  editions: [
    {
      sourceId: '19478',
      name: 'The Walking Dead',
      kind: 'tpb',
      publisher: 'Image',
      year: 2004,
      unitCount: 32,
      collects: [{ from: '1', to: '12' }],
      collectsLabel: '#1–12',
      source: 'gcd',
      volumes: [
        {
          number: '1',
          title: 'Days Gone Bye',
          contentsKnown: true,
          label: 'The Walking Dead (2003) #1–6',
          contents: [
            {
              seriesName: 'The Walking Dead (2003)',
              cvId: 18166,
              thisSeries: true,
              numbers: ['1', '2', '3', '4', '5', '6'],
              ranges: [{ from: '1', to: '6' }],
              label: '#1–6',
            },
          ],
        },
        {
          number: '2',
          title: 'Miles Behind Us',
          contentsKnown: true,
          label: 'The Walking Dead (2003) #7–12',
          contents: [
            {
              seriesName: 'The Walking Dead (2003)',
              cvId: 18166,
              thisSeries: true,
              numbers: ['7', '8', '9', '10', '11', '12'],
              ranges: [{ from: '7', to: '12' }],
              label: '#7–12',
            },
          ],
        },
        {
          number: '19',
          title: 'March to War',
          contentsKnown: false,
          label: null,
          contents: [],
        },
      ],
    },
    {
      sourceId: 'metron-3902',
      name: 'The Walking Dead Compendium',
      kind: 'compendium',
      publisher: 'Image',
      year: 2009,
      unitCount: 4,
      collects: [{ from: '1', to: '48' }],
      collectsLabel: '#1–48',
      source: 'metron',
      volumes: [
        {
          number: '1',
          contentsKnown: true,
          label: 'The Walking Dead (2003) #1–48',
          contents: [
            {
              seriesName: 'The Walking Dead (2003)',
              cvId: 18166,
              thisSeries: true,
              numbers: [],
              ranges: [{ from: '1', to: '48' }],
              label: '#1–48',
            },
          ],
        },
      ],
    },
  ],
});

export const onePieceEditions = (): MangaEditionList => ({
  mbId: 377,
  credits: [{ name: 'MangaBaka', url: 'https://mangabaka.org' }],
  editions: [
    {
      sourceId: 'c-standard',
      sourceIds: ['c-standard', 'c-standard-digital'],
      name: 'Standard Edition',
      kind: 'standard',
      kindDefaulted: false,
      publisher: 'VIZ Media',
      mediums: ['paperback', 'digital'],
      startDate: '2003-06-30',
      unitCount: 114,
    },
    {
      sourceId: 'c-omnibus',
      sourceIds: ['c-omnibus'],
      name: '3-in-1 Edition',
      kind: 'omnibus',
      kindDefaulted: false,
      publisher: 'VIZ Media',
      mediums: ['paperback'],
      startDate: '2009-07-07',
      unitCount: 37,
      volumesEach: 3,
      volumesNote: '≈ 3 volumes each',
    },
    {
      sourceId: 'c-box',
      sourceIds: ['c-box'],
      name: 'Box Set',
      kind: 'box_set',
      kindDefaulted: false,
      publisher: 'VIZ Media',
      mediums: ['paperback'],
      startDate: '2013-11-05',
      unitCount: 5,
    },
  ],
});

export const onePieceOmnibusVolumes = (): MangaEditionVolumes => ({
  mbId: 377,
  collectionId: 'c-omnibus',
  edition: onePieceEditions().editions[1],
  credits: [{ name: 'MangaBaka', url: 'https://mangabaka.org' }],
  volumes: [
    {
      number: '1',
      countType: 'main',
      subtitle: 'East Blue 1-2-3',
      releaseDate: '2009-07-07',
    },
    {
      number: '2',
      countType: 'main',
      subtitle: 'East Blue 4-5-6',
      releaseDate: '2009-10-06',
    },
  ],
});
