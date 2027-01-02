import { ScriptoriumError } from '@server/books/api/scriptorium';
import { getBookQuota } from '@server/books/lib/bookRequest';
import {
  MediaRequestStatus,
  MediaStatus,
  MediaType,
} from '@server/constants/media';
import { getRepository } from '@server/datasource';
import Media from '@server/entity/Media';
import {
  QuotaRestrictedError,
  RequestPermissionError,
} from '@server/entity/MediaRequest';
import type { User } from '@server/entity/User';
import type {
  CollectionSection,
  ComicSummary,
  MangaSummary,
  SerialsClient,
} from '@server/serials/api/scriptorium';
import type { SerialDeps } from '@server/serials/lib/dispatch';
import {
  SerialRequestValidationError,
  SerialsDisabledError,
  ThothNotConfiguredError,
  externalSourceOf,
  requestSerial,
  type SerialMediaType,
} from '@server/serials/lib/serialRequest';
import { In } from 'typeorm';

/** A member's standing in Seerr: its media status and whether a request is open or done. */
export interface CollectionMemberStatus {
  status: MediaStatus;
  /** A pending, approved or completed request exists (declined and failed ones don't count). */
  requested: boolean;
}

export type CollectionCard =
  | (MangaSummary & { mediaType: 'manga' })
  | (ComicSummary & { id: number; mediaType: 'comic' });

/** `GET /api/v1/{manga|comics}/series/:id/collection` (fork, catalog plan §6). */
export interface SerialCollection {
  name: string;
  /** The root series' ID (MangaBaka, or ComicVine volume): the collection page's address. */
  rootId: number;
  overview?: string | null;
  members: {
    position: number;
    relation: string;
    /** Manga: the member's shelf (scriptorium 0.1.34; absent from older ones and for comics). */
    section?: CollectionSection;
    /** Manga: on the root's sequel/prequel chain (scriptorium 0.1.34). */
    mainLine?: boolean;
    series: CollectionCard;
    mediaInfo?: CollectionMemberStatus;
  }[];
  totalMembers: number;
  truncated: boolean;
}

const OPEN_REQUESTS = [
  MediaRequestStatus.PENDING,
  MediaRequestStatus.APPROVED,
  MediaRequestStatus.COMPLETED,
];

/** Seerr's media rows for these series, one query; series Seerr has never seen are left out. */
export const collectionStatuses = async (
  type: SerialMediaType,
  seriesIds: number[]
): Promise<Map<number, CollectionMemberStatus>> => {
  if (seriesIds.length === 0) {
    return new Map();
  }
  const media = await getRepository(Media).find({
    where: {
      externalSource: externalSourceOf(type),
      externalId: In(seriesIds.map(String)),
    },
    relations: { requests: true },
  });
  return new Map(
    media.map((row) => [
      Number(row.externalId),
      {
        status: row.status,
        requested: (row.requests ?? []).some((request) =>
          OPEN_REQUESTS.includes(request.status)
        ),
      },
    ])
  );
};

/** Not yet requested: unknown to Seerr, or known without an open request and not held. */
export const isRequestable = (status?: CollectionMemberStatus) =>
  !status ||
  (!status.requested &&
    (status.status === MediaStatus.UNKNOWN ||
      status.status === MediaStatus.DELETED));

/** The collection as scriptorium gives it, members as Seerr cards with their status. `null` when there is none. */
export const serialCollection = async (
  type: SerialMediaType,
  seriesId: number,
  client: SerialsClient
): Promise<SerialCollection | null> => {
  let shaped: Omit<SerialCollection, 'members'> & {
    members: Omit<SerialCollection['members'][number], 'mediaInfo'>[];
  };
  try {
    if (type === MediaType.MANGA) {
      const data = await client.getMangaCollection(seriesId);
      if (!data) {
        return null;
      }
      shaped = {
        ...data,
        members: data.members.map((member) => ({
          ...member,
          series: { ...member.series, mediaType: 'manga' as const },
        })),
      };
    } else {
      const data = await client.getComicCollection(seriesId);
      if (!data) {
        return null;
      }
      const { rootCvId, ...rest } = data;
      shaped = {
        ...rest,
        rootId: rootCvId,
        members: data.members.map((member) => ({
          ...member,
          series: {
            ...member.series,
            id: member.series.cvId,
            mediaType: 'comic' as const,
          },
        })),
      };
    }
  } catch (error) {
    // scriptorium without its local catalog answers 503: no collection to show.
    if (error instanceof ScriptoriumError && error.status === 503) {
      return null;
    }
    throw error;
  }
  const statuses = await collectionStatuses(
    type,
    shaped.members.map((member) => member.series.id)
  );
  return {
    ...shaped,
    members: shaped.members.map((member) => ({
      ...member,
      mediaInfo: statuses.get(member.series.id),
    })),
  };
};

/** `POST /api/v1/{manga|comics}/series/:id/collection/request`: which members to request (default: every open one). */
export interface CollectionRequestBody {
  seriesIds?: number[];
}

export interface CollectionRequestResult {
  requested: number[];
  failed: { seriesId: number; message: string }[];
}

/** Errors that would fail every member alike: raised as they are when nothing was requested yet. */
const FATAL = [
  SerialsDisabledError,
  RequestPermissionError,
  ThothNotConfiguredError,
  QuotaRestrictedError,
];

/**
 * "Request collection": one whole-series request (today's request shape; Standard edition) per member not yet
 * requested, in the collection's order. The quota must cover them all, else nothing is requested. A member that
 * fails on its own is reported and the rest go on.
 */
export const requestCollection = async (
  type: SerialMediaType,
  seriesId: number,
  body: CollectionRequestBody,
  user: User,
  deps: SerialDeps
): Promise<CollectionRequestResult | null> => {
  const wanted = body?.seriesIds;
  if (
    wanted !== undefined &&
    (!Array.isArray(wanted) ||
      wanted.length > 100 ||
      !wanted.every((id) => Number.isInteger(id) && id > 0))
  ) {
    throw new SerialRequestValidationError('seriesIds is not valid.');
  }
  const collection = await serialCollection(type, seriesId, deps.scriptorium());
  if (!collection) {
    return null;
  }
  const open = collection.members
    .filter((member) => isRequestable(member.mediaInfo))
    .map((member) => member.series.id)
    .filter((id) => !wanted || wanted.includes(id));
  if (open.length === 0) {
    throw new SerialRequestValidationError('Nothing left to request.');
  }
  const quota = await getBookQuota(user);
  if (quota.remaining !== undefined && quota.remaining < open.length) {
    throw new QuotaRestrictedError('Quota exceeded.');
  }
  const result: CollectionRequestResult = { requested: [], failed: [] };
  for (const [index, id] of open.entries()) {
    try {
      await requestSerial(type, { seriesId: id }, user, deps);
      result.requested.push(id);
    } catch (error) {
      const fatal = FATAL.some((kind) => error instanceof kind);
      if (fatal && result.requested.length === 0) {
        throw error;
      }
      if (fatal) {
        result.failed.push(
          ...open
            .slice(index)
            .map((seriesId) => ({ seriesId, message: error.message }))
        );
        break;
      }
      result.failed.push({ seriesId: id, message: error.message });
    }
  }
  return result;
};
