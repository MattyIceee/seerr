import { MediaStatus } from '@server/constants/media';
import type { CollectionSection } from '@server/serials/api/scriptorium';
import type {
  CollectionMemberStatus,
  SerialCollection,
} from '@server/serials/lib/collection';

export type CollectionMember = SerialCollection['members'][number];

/** Where a collection lives: under its root series' ID, so every member links to the same page. */
export const collectionPath = (type: 'manga' | 'comic', rootId: number) =>
  `/${type === 'manga' ? 'manga' : 'comics'}/collection/${rootId}`;

/** Not yet requested (same rule as the server's `isRequestable`). */
export const memberOpen = (status?: CollectionMemberStatus) =>
  !status ||
  (!status.requested &&
    (status.status === MediaStatus.UNKNOWN ||
      status.status === MediaStatus.DELETED));

/** Upstream's collection badge: available when every member is, partially when some are (or are partly). */
export const collectionStatus = (members: CollectionMember[]): MediaStatus => {
  const statuses = members.map((member) => member.mediaInfo?.status);
  if (
    members.length > 0 &&
    statuses.every((status) => status === MediaStatus.AVAILABLE)
  ) {
    return MediaStatus.AVAILABLE;
  }
  if (
    statuses.some(
      (status) =>
        status === MediaStatus.AVAILABLE ||
        status === MediaStatus.PARTIALLY_AVAILABLE
    )
  ) {
    return MediaStatus.PARTIALLY_AVAILABLE;
  }
  if (members.length > 0 && members.every((m) => !memberOpen(m.mediaInfo))) {
    return MediaStatus.PENDING;
  }
  return MediaStatus.UNKNOWN;
};

/** A member's title as its card shows it. */
export const memberTitle = (member: CollectionMember) =>
  member.series.mediaType === 'manga'
    ? member.series.title
    : member.series.displayName;

/** A manga member's shelf; older scriptorium sends none, so light novels are told apart by format. Comics have none. */
export const memberSection = (
  member: CollectionMember
): CollectionSection | null => {
  if (member.series.mediaType !== 'manga') {
    return null;
  }
  return (
    member.section ?? (member.series.format === 'novel' ? 'novel' : 'manga')
  );
};

export interface CollectionGroup {
  /** `null`: comics, one unnamed group. */
  section: CollectionSection | null;
  members: CollectionMember[];
}

/**
 * Members by section, empty sections left out: sections in the order their first member comes (scriptorium puts the
 * root's section first), members in scriptorium's order (main line first, then by start date).
 */
export const collectionGroups = (
  members: CollectionMember[]
): CollectionGroup[] => {
  const groups: CollectionGroup[] = [];
  for (const member of members) {
    const section = memberSection(member);
    const group = groups.find((other) => other.section === section);
    if (group) {
      group.members.push(member);
    } else {
      groups.push({ section, members: [member] });
    }
  }
  return groups;
};
