import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { MediaStatus } from '@server/constants/media';
import {
  collectionGroups,
  collectionPath,
  collectionStatus,
  memberOpen,
  memberSection,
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

const shelved = (
  id: number,
  format: string,
  section?: CollectionMember['section']
): CollectionMember => {
  const base = member(id);
  return {
    ...base,
    section,
    mainLine: id === 1,
    series: { ...base.series, format } as CollectionMember['series'],
  };
};

const comic = (id: number): CollectionMember => ({
  position: id,
  relation: 'volume',
  series: {
    id,
    cvId: id,
    name: `Volume ${id}`,
    displayName: `Volume ${id}`,
    mediaType: 'comic',
  } as unknown as CollectionMember['series'],
});

describe('serial collections', () => {
  it('groups members by section in the order scriptorium lists them', () => {
    // A novel-rooted collection: the novels first, then manga, then an art book; members keep their order.
    const groups = collectionGroups([
      shelved(1, 'novel', 'novel'),
      shelved(2, 'novel', 'novel'),
      shelved(3, 'manga', 'manga'),
      shelved(4, 'other', 'artbook'),
      shelved(5, 'manhwa', 'manga'),
    ]);
    assert.deepEqual(
      groups.map((group) => [
        group.section,
        group.members.map((m) => m.series.id),
      ]),
      [
        ['novel', [1, 2]],
        ['manga', [3, 5]],
        ['artbook', [4]],
      ]
    );
    assert.deepEqual(collectionGroups([]), []);
  });

  it('falls back to the format when scriptorium sends no sections', () => {
    assert.equal(memberSection(shelved(1, 'novel')), 'novel');
    assert.equal(memberSection(shelved(2, 'manhua')), 'manga');
    assert.equal(memberSection(shelved(3, 'other', 'artbook')), 'artbook');
    const groups = collectionGroups([
      shelved(1, 'manga'),
      shelved(2, 'novel'),
      shelved(3, 'manga'),
    ]);
    assert.deepEqual(
      groups.map((group) => group.section),
      ['manga', 'novel']
    );
  });

  it('keeps comics in one unnamed group', () => {
    assert.equal(memberSection(comic(1)), null);
    const groups = collectionGroups([comic(1), comic(2)]);
    assert.equal(groups.length, 1);
    assert.equal(groups[0].section, null);
    assert.equal(groups[0].members.length, 2);
  });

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
