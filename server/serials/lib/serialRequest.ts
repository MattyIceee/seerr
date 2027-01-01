import { getBookQuota } from '@server/books/lib/bookRequest';
import {
  autoApprovesSerial,
  canRequestSerial,
} from '@server/books/lib/permissionsExt';
import {
  MediaRequestStatus,
  MediaStatus,
  MediaType,
} from '@server/constants/media';
import dataSource, { getRepository } from '@server/datasource';
import Media from '@server/entity/Media';
import {
  MediaRequest,
  QuotaRestrictedError,
  RequestPermissionError,
} from '@server/entity/MediaRequest';
import type { User } from '@server/entity/User';
import SerialRequest from '@server/entity/serials/SerialRequest';
import { Notification } from '@server/lib/notifications';
import { Permission } from '@server/lib/permissions';
import { getSettings } from '@server/lib/settings';
import logger from '@server/logger';
import {
  createSerialsClient,
  type SerialsClient,
} from '@server/serials/api/scriptorium';
import { createThothClient, thothConfigured } from '@server/serials/api/thoth';
import {
  dispatchSerialRequest,
  type SerialDeps,
} from '@server/serials/lib/dispatch';
import { comicsEnabled, mangaEnabled } from '@server/serials/lib/switch';
import requestLock, {
  mediaKey,
  mediaLock,
  userKey,
} from '@server/utils/requestLock';
import { IsNull, Not } from 'typeorm';

export type SerialMediaType = MediaType.MANGA | MediaType.COMIC;

const defaultSerialDeps: SerialDeps = {
  scriptorium: createSerialsClient,
  thoth: createThothClient,
};

export class SerialsDisabledError extends Error {}
export class SerialRequestValidationError extends Error {}
export class SerialNotFoundError extends Error {}
export class ThothNotConfiguredError extends Error {}

/** `POST /api/v1/manga/request` and `/api/v1/comics/request`. */
export interface SerialRequestBody {
  /** MangaBaka series ID (manga) or ComicVine volume ID (comics). */
  seriesId: number;
  unitKind?: 'volume' | 'chapter' | 'issue' | null;
  /** First unit; null with `toUnit` null and no `extraUnits` = the whole series. */
  fromUnit?: string | null;
  /** Last unit; null = open-ended ("all + future"). */
  toUnit?: string | null;
  extraUnits?: string[];
  /** The "In progress" tile: chapters after the last volume. */
  isLoose?: boolean;
  /** Advanced requesters only (else ignored): a Thoth root folder path and profile id. */
  rootFolder?: string | null;
  profileId?: number | null;
}

export const externalSourceOf = (type: SerialMediaType) =>
  type === MediaType.MANGA ? 'mangabaka' : 'comicvine';

const UNIT = /^[\w ./-]{1,24}$/;

const cleanUnit = (value: unknown, field: string): string | null => {
  if (value === undefined || value === null || value === '') {
    return null;
  }
  const unit = String(value).trim();
  if (!UNIT.test(unit)) {
    throw new SerialRequestValidationError(`${field} is not a valid unit.`);
  }
  return unit;
};

export const validateSerialBody = (body: SerialRequestBody) => {
  if (!Number.isInteger(body?.seriesId) || body.seriesId <= 0) {
    throw new SerialRequestValidationError('A valid seriesId is required.');
  }
  if (
    body.unitKind != null &&
    !['volume', 'chapter', 'issue'].includes(body.unitKind)
  ) {
    throw new SerialRequestValidationError('unitKind is not valid.');
  }
  const extras = body.extraUnits ?? [];
  if (!Array.isArray(extras) || extras.length > 500) {
    throw new SerialRequestValidationError('extraUnits is not valid.');
  }
  return {
    unitKind: body.unitKind ?? null,
    fromUnit: cleanUnit(body.fromUnit, 'fromUnit'),
    toUnit: cleanUnit(body.toUnit, 'toUnit'),
    extraUnits: [
      ...new Set(extras.map((unit) => cleanUnit(unit, 'extraUnits') ?? '')),
    ].filter(Boolean),
    isLoose: !!body.isLoose,
  };
};

/** The Thoth root folder and profile a request names, kept only for users allowed advanced requests. */
export const thothChoice = (body: SerialRequestBody, user: User) => {
  if (
    !user.hasPermission(
      [Permission.REQUEST_ADVANCED, Permission.MANAGE_REQUESTS],
      { type: 'or' }
    )
  ) {
    return { thothRootFolder: null, thothProfileId: null };
  }
  if (
    body.rootFolder != null &&
    (typeof body.rootFolder !== 'string' ||
      !body.rootFolder.startsWith('/') ||
      body.rootFolder.length > 500)
  ) {
    throw new SerialRequestValidationError('rootFolder is not valid.');
  }
  if (
    body.profileId != null &&
    (!Number.isInteger(body.profileId) || body.profileId <= 0)
  ) {
    throw new SerialRequestValidationError('profileId is not valid.');
  }
  return {
    thothRootFolder: body.rootFolder ?? null,
    thothProfileId: body.profileId ?? null,
  };
};

/**
 * Design D13: a request follows new units only when it is open-ended (or the whole series) and the admin setting is
 * on. A list of chosen units never follows.
 */
export const followsFuture = (unit: {
  toUnit: string | null;
  extraUnits: string[];
  fromUnit: string | null;
}): boolean =>
  getSettings().serials.followFuture &&
  unit.toUnit === null &&
  (unit.fromUnit !== null || unit.extraUnits.length === 0);

const sectionEnabled = (type: SerialMediaType) =>
  type === MediaType.MANGA ? mangaEnabled() : comicsEnabled();

const seriesExists = async (
  type: SerialMediaType,
  seriesId: number,
  client: SerialsClient
) =>
  type === MediaType.MANGA
    ? !!(await client.getMangaSeries(seriesId))
    : !!(await client.getComicSeries(seriesId));

/** The new-request notification, after the transaction commits (another connection reads the rows). */
const notifyCreated = async (requestId: number, autoApproved: boolean) => {
  try {
    const request = await getRepository(MediaRequest).findOneOrFail({
      where: { id: requestId },
      relations: { media: true, requestedBy: true, modifiedBy: true },
    });
    MediaRequest.sendNotification(
      request,
      request.media,
      autoApproved
        ? Notification.MEDIA_AUTO_APPROVED
        : Notification.MEDIA_PENDING
    );
  } catch (e) {
    logger.error('Failed to send the notification for a new serial request', {
      label: 'Serial Request',
      requestId,
      errorMessage: e.message,
    });
  }
};

/**
 * Records a manga or comic request: the media row on first sight, a `media_request` and its `serial_request`.
 * Auto-approved requests are sent to Thoth at once; others when an admin approves them.
 */
export const requestSerial = async (
  type: SerialMediaType,
  body: SerialRequestBody,
  user: User,
  deps: SerialDeps = defaultSerialDeps
): Promise<MediaRequest> => {
  if (!sectionEnabled(type)) {
    throw new SerialsDisabledError(
      type === MediaType.MANGA ? 'Manga is disabled' : 'Comics are disabled'
    );
  }
  if (!canRequestSerial(user, type)) {
    throw new RequestPermissionError(
      `You do not have permission to request ${type === MediaType.MANGA ? 'manga' : 'comics'}.`
    );
  }
  if (!thothConfigured()) {
    throw new ThothNotConfiguredError('Thoth is not configured.');
  }
  const units = validateSerialBody(body);
  const choice = thothChoice(body, user);
  if (!(await seriesExists(type, body.seriesId, deps.scriptorium()))) {
    throw new SerialNotFoundError('Series not found.');
  }
  const autoApprove = autoApprovesSerial(user, type);
  const externalSource = externalSourceOf(type);
  const externalId = String(body.seriesId);

  const request = await requestLock.dispatch(userKey(user.id), () =>
    mediaLock.dispatch(mediaKey(type, body.seriesId), () =>
      dataSource.transaction(async (manager) => {
        // The book quota covers manga and comics too; a series request counts as one (D12).
        if ((await getBookQuota(user, manager)).restricted) {
          throw new QuotaRestrictedError('Quota exceeded.');
        }
        let media = await manager.findOne(Media, {
          where: { externalSource, externalId },
        });
        if (!media) {
          media = await manager.save(
            new Media({
              mediaType: type,
              externalSource,
              externalId,
              status: MediaStatus.UNKNOWN,
            })
          );
        }
        const created = await manager.save(
          new MediaRequest({
            type,
            media,
            requestedBy: user,
            modifiedBy: autoApprove ? user : undefined,
            status: autoApprove
              ? MediaRequestStatus.APPROVED
              : MediaRequestStatus.PENDING,
            is4k: false,
          })
        );
        await manager.save(
          new SerialRequest({
            request: created,
            ...units,
            ...choice,
            followFuture: followsFuture(units),
          })
        );
        return created;
      })
    )
  );

  await notifyCreated(request.id, autoApprove);
  if (autoApprove) {
    await dispatchSerialRequest(request.id, deps);
  }
  return request;
};

/**
 * "Stop following in Thoth" (design §8.7, admins only): Thoth stops adding new volumes/issues for the series, and its
 * requests no longer follow. Deleting a request does not do this (same as TV/Sonarr).
 */
export const stopFollowing = async (
  type: SerialMediaType,
  seriesId: number,
  user: User,
  deps: SerialDeps = defaultSerialDeps
): Promise<void> => {
  if (!sectionEnabled(type)) {
    throw new SerialsDisabledError(
      type === MediaType.MANGA ? 'Manga is disabled' : 'Comics are disabled'
    );
  }
  if (!user.hasPermission(Permission.MANAGE_REQUESTS)) {
    throw new RequestPermissionError(
      'You do not have permission to manage requests.'
    );
  }
  if (!thothConfigured()) {
    throw new ThothNotConfiguredError('Thoth is not configured.');
  }
  const following = await getRepository(SerialRequest).find({
    where: {
      followFuture: true,
      thothSeriesId: Not(IsNull()),
      request: {
        media: {
          externalSource: externalSourceOf(type),
          externalId: String(seriesId),
        },
      },
    },
  });
  const thothSeriesId = following[0]?.thothSeriesId;
  if (thothSeriesId == null) {
    throw new SerialNotFoundError('Thoth is not following this series.');
  }
  await deps.thoth().setFollow(thothSeriesId, false);
  await getRepository(SerialRequest).save(
    following.map((serial) => Object.assign(serial, { followFuture: false }))
  );
};
