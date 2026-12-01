import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { IssueType, IssueTypeName } from '@server/constants/issue';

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
      ],
      [1, 2, 3, 4, 5, 6, 7, 8]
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
});
