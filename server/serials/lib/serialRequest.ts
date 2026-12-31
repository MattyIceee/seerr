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
  RequestPermissionError,
} from '@server/entity/MediaRequest';
import type { User } from '@server/entity/User';
import SerialRequest from '@server/entity/serials/SerialRequest';
import { Notification } from '@server/lib/notifications';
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
  if (!(await seriesExists(type, body.seriesId, deps.scriptorium()))) {
    throw new SerialNotFoundError('Series not found.');
  }
  const autoApprove = autoApprovesSerial(user, type);
  const externalSource = externalSourceOf(type);
  const externalId = String(body.seriesId);

  const request = await requestLock.dispatch(userKey(user.id), () =>
    mediaLock.dispatch(mediaKey(type, body.seriesId), () =>
      dataSource.transaction(async (manager) => {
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
