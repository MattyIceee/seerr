import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  IssueType,
  IssueTypeName,
  issueTypeNameFor,
} from '@server/constants/issue';

describe('IssueType', () => {
  it('keeps the upstream values and appends the book types', () => {
    assert.deepStrictEqual(
      [
        IssueType.VIDEO,
        IssueType.AUDIO,
        IssueType.SUBTITLES,
        IssueType.OTHER,
        IssueType.WRONG_EDITION,
        IssueType.METADATA,
        IssueType.CHAPTERS,
        IssueType.FILE_QUALITY,
        IssueType.MISSING_PAGES,
        IssueType.WRONG_LANGUAGE,
        IssueType.WRONG_ORDER,
      ],
      [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]
    );
  });

  it('names every issue type', () => {
    for (const value of Object.values(IssueType)) {
      if (typeof value === 'number') {
        assert.ok(IssueTypeName[value as IssueType], `name for ${value}`);
      }
    }
    assert.equal(IssueTypeName[IssueType.VIDEO], 'Video');
    assert.equal(IssueTypeName[IssueType.OTHER], 'Other');
  });

  it('renames wrong edition and file quality for manga and comics', () => {
    assert.equal(
      issueTypeNameFor(IssueType.WRONG_EDITION, 'manga'),
      'Wrong Series'
    );
    assert.equal(
      issueTypeNameFor(IssueType.FILE_QUALITY, 'comic'),
      'Image Quality'
    );
    assert.equal(
      issueTypeNameFor(IssueType.WRONG_EDITION, 'book'),
      'Wrong Edition'
    );
    assert.equal(issueTypeNameFor(IssueType.OTHER, 'manga'), 'Other');
  });
});
