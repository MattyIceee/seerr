import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

import {
  compareDeclared,
  compareProps,
  objectSchema,
  type OpenApiDocument,
} from '@server/books/contracts/openapiCompare';
import { SourceShapes } from '@server/books/contracts/tsShapes';

const ROOT = path.join(__dirname, '../../..');
const CLIENT_PATH = path.join(ROOT, 'server/books/api/scriptorium.ts');
const CONTRACT_PATH = path.join(
  ROOT,
  'fork/contracts/scriptorium.openapi.json'
);

const loadContract = (): OpenApiDocument =>
  JSON.parse(fs.readFileSync(CONTRACT_PATH, 'utf8'));

/** Declared interface -> contract schema(s) it stands for. */
const REFS: Record<string, string[]> = {
  ScriptoriumAuthorSummary: ['BookAuthor'],
  ScriptoriumSeriesSummary: ['BookSeriesRef'],
  ScriptoriumTag: ['Tag'],
  ScriptoriumBookSummary: ['BookSummary', 'SeriesBook'],
  ScriptoriumEdition: ['Edition'],
  ScriptoriumBook: ['Book'],
  ScriptoriumAuthor: ['Author'],
  ScriptoriumSeries: ['Series'],
  // generic parameter of ScriptoriumPagedResponse
  T: ['BookSummary', 'SearchResult'],
};

const PAIRS: [declared: string, schema: string][] = [
  ['ScriptoriumAuthorSummary', 'BookAuthor'],
  ['ScriptoriumSeriesSummary', 'BookSeriesRef'],
  ['ScriptoriumTag', 'Tag'],
  ['ScriptoriumBookSummary', 'BookSummary'],
  ['ScriptoriumEdition', 'Edition'],
  ['ScriptoriumBook', 'Book'],
  ['ScriptoriumAuthor', 'Author'],
  ['ScriptoriumSeries', 'Series'],
  ['ScriptoriumPagedResponse', 'PagedBooks'],
  ['ScriptoriumWhoami', 'WhoamiResponse'],
];

/** Client endpoint -> schema its 200 response must use. */
const ENDPOINT_RESPONSES: Record<string, string> = {
  '/v1/whoami': 'WhoamiResponse',
  '/v1/books/{}': 'Book',
  '/v1/books/batch': 'BookBatchResponse',
  '/v1/books/{}/similar': 'PagedBooks',
  '/v1/editions/{}': 'Edition',
  '/v1/authors/{}': 'Author',
  '/v1/authors/{}/books': 'AuthorBooksResponse',
  '/v1/series/{}': 'Series',
  '/v1/search': 'SearchResponse',
  '/v1/lookup': 'Lookup',
};

/**
 * Differences between the client's declared types and the committed contract
 * that are known and tracked as follow-ups. Each key is the start of a problem
 * message. The test fails when a listed difference no longer exists, so the
 * list can only shrink as the client or contract is fixed.
 */
const KNOWN_DRIFT: Record<string, string> = {
  'ScriptoriumSeriesSummary.position':
    'the contract leaves a series position optional and nullable; the client declares it as a required number',
  'ScriptoriumBookSummary.subtitle':
    'the contract leaves subtitle optional; the client declares it required',
  'ScriptoriumAuthor.identifiers':
    'the client declares an identifiers map the contract does not have',
  'ScriptoriumWhoami.name':
    'the client declares name; the contract returns client',
  'ScriptoriumEdition.subtitle':
    'the client declares an edition subtitle the contract does not have',
  'ScriptoriumBook.subtitle':
    'the contract leaves subtitle optional; the client declares it required',
  'ScriptoriumSearchResult(book).subtitle':
    'the contract leaves subtitle optional; the client declares it required',
  'ScriptoriumBook.editions.unknown':
    'the client declares an unknown edition group the contract does not have',
  'ScriptoriumLookup(':
    'the client models a lookup as a found or not-found union with isbn10 and isbn13 schemes and required edition, book and source; the contract has one object with scheme isbn or asin and optional, nullable edition, book and source',
  '/v1/lists: ':
    'the client reads curated lists; the committed contract has no lists endpoints yet',
  '/v1/lists/{}: ':
    'the client reads curated lists; the committed contract has no lists endpoints yet',
};

const normalize = (endpoint: string): string =>
  endpoint
    .replace(/\$\{[^}]*\}/g, '{}')
    .replace(/\{[^}]*\}/g, '{}')
    .replace(/\?.*$/, '');

const clientEndpoints = (): string[] => {
  const source = fs.readFileSync(CLIENT_PATH, 'utf8');
  const found = new Set<string>();

  for (const match of source.matchAll(/[`'](\/v1\/[^`']*)[`']/g)) {
    found.add(normalize(match[1]));
  }

  return [...found];
};

const contractPaths = (doc: OpenApiDocument): Map<string, string> =>
  new Map(Object.keys(doc.paths).map((key) => [normalize(key), key]));

const responseSchema = (
  doc: OpenApiDocument,
  specPath: string
): string | undefined => {
  const get = doc.paths[specPath]?.get as {
    responses?: Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  };

  return get?.responses?.['200']?.content?.['application/json']?.schema?.$ref
    ?.split('/')
    .pop();
};

const checkTypes = (doc: OpenApiDocument): string[] => {
  const shapes = new SourceShapes(CLIENT_PATH);
  const problems: string[] = [];

  for (const [declared, schema] of PAIRS) {
    problems.push(...compareDeclared(shapes, doc, declared, schema, REFS));
  }

  // The search result union: one declared variant per contract variant.
  const search = shapes.declared('ScriptoriumSearchResult');
  const variants = doc.components.schemas.SearchResult.oneOf as unknown[];

  if (!search?.variants || search.variants.length !== variants.length) {
    problems.push('ScriptoriumSearchResult: variants differ from the contract');
  } else {
    for (const declared of search.variants) {
      const mediaType = declared.mediaType?.alts[0];
      const literal = mediaType?.kind === 'literal' ? mediaType.value : '';
      const match = variants.find((variant) =>
        objectSchema(doc, variant).properties.mediaType?.enum?.includes(literal)
      );

      problems.push(
        ...(match
          ? compareProps(
              doc,
              declared,
              match,
              REFS,
              `ScriptoriumSearchResult(${literal})`
            )
          : [
              `ScriptoriumSearchResult(${literal}): variant is not in the contract`,
            ])
      );
    }
  }

  // The lookup union: both variants compare against the one contract object.
  const lookup = shapes.declared('ScriptoriumLookup');

  for (const [index, declared] of (lookup?.variants ?? []).entries()) {
    problems.push(
      ...compareProps(
        doc,
        declared,
        doc.components.schemas.Lookup,
        { ...REFS, ScriptoriumLookup: ['Lookup'] },
        `ScriptoriumLookup(${index})`
      )
    );
  }

  return problems;
};

const checkEndpoints = (doc: OpenApiDocument): string[] => {
  const problems: string[] = [];
  const specPaths = contractPaths(doc);

  for (const endpoint of clientEndpoints()) {
    const specPath = specPaths.get(endpoint);

    if (!specPath) {
      problems.push(`${endpoint}: endpoint is not in the contract`);
      continue;
    }

    const expected = ENDPOINT_RESPONSES[endpoint];

    if (expected && responseSchema(doc, specPath) !== expected) {
      problems.push(
        `${endpoint}: the contract responds with ${responseSchema(doc, specPath)}, the client expects ${expected}`
      );
    }
  }

  return problems;
};

const splitDrift = (
  problems: string[]
): { unexpected: string[]; stale: string[] } => {
  const used = new Set<string>();
  const unexpected = problems.filter((problem) => {
    const key = Object.keys(KNOWN_DRIFT).find((known) =>
      problem.startsWith(known)
    );

    if (key) {
      used.add(key);
    }

    return !key;
  });

  return {
    unexpected,
    stale: Object.keys(KNOWN_DRIFT).filter((key) => !used.has(key)),
  };
};

describe('scriptorium contract', () => {
  it('has a committed copy of the contract', () => {
    const doc = loadContract();

    assert.ok(Object.keys(doc.paths).length > 0);
    assert.ok(doc.components.schemas.Book);
  });

  it('matches the response types and endpoints the client declares', () => {
    const doc = loadContract();
    const { unexpected, stale } = splitDrift([
      ...checkTypes(doc),
      ...checkEndpoints(doc),
    ]);

    assert.deepStrictEqual(unexpected, []);
    assert.deepStrictEqual(stale, [], 'known drift that no longer exists');
  });

  it('fails when a field is renamed in the contract', () => {
    const doc = loadContract();
    const { properties } = objectSchema(
      doc,
      doc.components.schemas.BookSummary
    );

    properties.name = properties.title;
    delete properties.title;
    doc.components.schemas.BookSummary.properties = properties;

    const { unexpected } = splitDrift(checkTypes(doc));

    assert.ok(
      unexpected.some((problem) =>
        problem.startsWith(
          'ScriptoriumBookSummary.title: field is not in the contract'
        )
      ),
      unexpected.join('\n')
    );
  });

  it('fails when a required field becomes optional or changes type', () => {
    const doc = loadContract();

    doc.components.schemas.Edition.required = (
      doc.components.schemas.Edition.required as string[]
    ).filter((name) => name !== 'bookId');
    doc.components.schemas.Edition.properties.id = { type: 'string' };

    const { unexpected } = splitDrift(checkTypes(doc));

    assert.ok(
      unexpected.some((problem) =>
        problem.startsWith('ScriptoriumEdition.bookId: declared required')
      )
    );
    assert.ok(
      unexpected.some((problem) =>
        problem.startsWith('ScriptoriumEdition.id: declared number')
      )
    );
  });

  it('fails when an endpoint is removed from the contract', () => {
    const doc = loadContract();

    delete doc.paths['/v1/editions/{id}'];

    assert.ok(
      splitDrift(checkEndpoints(doc)).unexpected.some((problem) =>
        problem.startsWith('/v1/editions/{}: endpoint is not in the contract')
      )
    );
  });
});
