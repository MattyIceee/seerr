import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { IssueType } from '@server/constants/issue';
import {
  isIssueTypeOffered,
  issueTypeMediaTypes,
  type IssueMediaType,
} from './issueTypes';

const offeredFor = (mediaType: IssueMediaType) =>
  Object.values(IssueType)
    .filter((value): value is IssueType => typeof value === 'number')
    .filter((issueType) => isIssueTypeOffered(issueType, mediaType));

describe('issue types per media type', () => {
  it('offers movies and TV exactly the upstream issue types', () => {
    const upstream = [
      IssueType.VIDEO,
      IssueType.AUDIO,
      IssueType.SUBTITLES,
      IssueType.OTHER,
    ];

    assert.deepStrictEqual(offeredFor('movie'), upstream);
    assert.deepStrictEqual(offeredFor('tv'), upstream);
  });

  it('offers books their types', () => {
    assert.deepStrictEqual(offeredFor('book'), [
      IssueType.OTHER,
      IssueType.WRONG_EDITION,
      IssueType.METADATA,
      IssueType.CHAPTERS,
      IssueType.FILE_QUALITY,
    ]);
  });

  it('offers manga and comics their types', () => {
    assert.deepStrictEqual(offeredFor('manga'), [
      IssueType.OTHER,
      IssueType.WRONG_EDITION,
      IssueType.METADATA,
      IssueType.FILE_QUALITY,
      IssueType.MISSING_PAGES,
      IssueType.WRONG_LANGUAGE,
      IssueType.WRONG_ORDER,
    ]);
    assert.deepStrictEqual(offeredFor('comic'), [
      IssueType.OTHER,
      IssueType.WRONG_EDITION,
      IssueType.METADATA,
      IssueType.FILE_QUALITY,
      IssueType.MISSING_PAGES,
    ]);
  });

  it('covers every issue type', () => {
    assert.equal(Object.keys(issueTypeMediaTypes).length, 11);
  });
});
