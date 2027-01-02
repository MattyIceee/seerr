import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { MediaStatus } from '@server/constants/media';
import {
  collectionPath,
  collectionStatus,
  memberOpen,
  type CollectionMember,
} from './collection';

const member = (
  id: number,
  mediaInfo?: CollectionMember['mediaInfo']
): CollectionMember => ({
  position: id,
  relation: id === 1 ? 'root' : 'sequel',
  series: {
    id,
    title: `Part ${id}`,
    format: 'manga',
    status: 'completed',
    authors: [],
    licensedEn: false,
    mediaType: 'manga',
  },
  mediaInfo,
});

describe('serial collections', () => {
  it('addresses a collection by its root series', () => {
    assert.equal(collectionPath('manga', 3397), '/manga/collection/3397');
    assert.equal(collectionPath('comic', 2127), '/comics/collection/2127');
  });

  it('treats unknown, declined-only and deleted members as open', () => {
    assert.equal(memberOpen(undefined), true);
    assert.equal(
      memberOpen({ status: MediaStatus.UNKNOWN, requested: false }),
      true
    );
    assert.equal(
      memberOpen({ status: MediaStatus.DELETED, requested: false }),
      true
    );
    assert.equal(
      memberOpen({ status: MediaStatus.UNKNOWN, requested: true }),
      false
    );
    assert.equal(
      memberOpen({ status: MediaStatus.AVAILABLE, requested: false }),
      false
    );
  });

  it('sums members up like upstream collections', () => {
    const available = { status: MediaStatus.AVAILABLE, requested: true };
    const pending = { status: MediaStatus.UNKNOWN, requested: true };
    assert.equal(
      collectionStatus([member(1, available), member(2, available)]),
      MediaStatus.AVAILABLE
    );
    assert.equal(
      collectionStatus([member(1, available), member(2)]),
      MediaStatus.PARTIALLY_AVAILABLE
    );
    assert.equal(
      collectionStatus([member(1, pending), member(2, pending)]),
      MediaStatus.PENDING
    );
    assert.equal(
      collectionStatus([member(1, pending), member(2)]),
      MediaStatus.UNKNOWN
    );
  });
});
