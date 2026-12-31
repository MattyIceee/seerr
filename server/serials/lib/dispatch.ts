import {
  MediaRequestStatus,
  MediaStatus,
  MediaType,
} from '@server/constants/media';
import { getRepository } from '@server/datasource';
import Media from '@server/entity/Media';
import { MediaRequest } from '@server/entity/MediaRequest';
import SerialRequest from '@server/entity/serials/SerialRequest';
import { Notification } from '@server/lib/notifications';
import logger from '@server/logger';
import {
  createSerialsClient,
  type SerialsClient,
} from '@server/serials/api/scriptorium';
import {
  createThothClient,
  thothConfigured,
  type ThothClient,
  type ThothKind,
} from '@server/serials/api/thoth';
import { comicsEnabled, mangaEnabled } from '@server/serials/lib/switch';
import { In } from 'typeorm';

export interface SerialDeps {
  thoth: () => ThothClient;
  scriptorium: () => SerialsClient;
}

const defaultDeps: SerialDeps = {
  thoth: createThothClient,
  scriptorium: createSerialsClient,
};

/** Thoth's HTTP status in a wrapped client error, if it answered at all. */
const thothStatus = (error: unknown): number | undefined =>
  (error as { cause?: { response?: { status?: number } } })?.cause?.response
    ?.status;

const loadRequest = (id: number) =>
  getRepository(MediaRequest).findOne({
    where: { id },
    relations: { media: true, requestedBy: true, modifiedBy: true },
  });

const loadSerial = (requestId: number) =>
  getRepository(SerialRequest).findOne({
    where: { request: { id: requestId } },
  });

const markFailed = async (request: MediaRequest, reason: string) => {
  logger.warn('Thoth refused a serial request', {
    label: 'Serial Request',
    requestId: request.id,
    reason,
  });
  request.status = MediaRequestStatus.FAILED;
  await getRepository(MediaRequest).save(request);
  MediaRequest.sendNotification(
    request,
    request.media,
    Notification.MEDIA_FAILED
  );
};

/** Light novels are manga with format `novel`; Thoth files them apart. */
const thothKind = async (
  media: Media,
  scriptorium: SerialsClient
): Promise<ThothKind> => {
  if (media.mediaType === MediaType.COMIC) {
    return 'comic';
  }
  const series = await scriptorium.getMangaSeries(Number(media.externalId));
  return series?.format === 'novel' ? 'novel' : 'manga';
};

/**
 * Sends an approved manga or comic request to Thoth (idempotent: Thoth keys it on the Seerr request ID) and keeps
 * Thoth's IDs. Thoth's 4xx answers fail the request; an unreachable Thoth leaves it for the next sync.
 */
export const dispatchSerialRequest = async (
  requestId: number,
  deps: SerialDeps = defaultDeps
): Promise<void> => {
  const request = await loadRequest(requestId);
  const serial = await loadSerial(requestId);
  if (
    !request ||
    !serial ||
    request.status !== MediaRequestStatus.APPROVED ||
    serial.thothRequestId != null ||
    !request.media.externalId
  ) {
    return;
  }

  try {
    const thoth = deps.thoth();
    const kind = await thothKind(request.media, deps.scriptorium());
    const [folders, profiles] = await Promise.all([
      thoth.getRootFolders(),
      thoth.getProfiles(),
    ]);
    const folder = folders.find((candidate) => candidate.kind === kind);
    const profile = profiles.find((candidate) => candidate.kind === kind);
    if (!folder || !profile) {
      await markFailed(request, `Thoth has no ${kind} root folder or profile`);
      return;
    }
    const created = await thoth.addRequest({
      mediaType: request.type === MediaType.COMIC ? 'comic' : 'manga',
      externalId: request.media.externalId,
      rootFolder: folder.path,
      profileId: profile.id,
      seerrRequestId: request.id,
      unitKind: serial.unitKind,
      fromUnit: serial.fromUnit,
      toUnit: serial.toUnit,
      extraUnits: serial.extraUnits,
      followFuture: serial.followFuture,
      isLoose: serial.isLoose,
      tradeCvIssueId: serial.tradeCvIssueId,
    });
    serial.thothRequestId = created.id;
    serial.thothSeriesId = created.seriesId;
    await getRepository(SerialRequest).save(serial);
  } catch (error) {
    const status = thothStatus(error);
    if (status !== undefined && status >= 400 && status < 500) {
      await markFailed(request, error.message);
      return;
    }
    logger.error('Could not reach Thoth for a serial request', {
      label: 'Serial Request',
      requestId,
      errorMessage: error.message,
    });
  }
};

/** Media status from its requests: available once every live request is complete. */
const refreshMediaStatus = async (mediaId: number) => {
  const media = await getRepository(Media).findOneOrFail({
    where: { id: mediaId },
  });
  const requests = await getRepository(MediaRequest).find({
    where: {
      media: { id: mediaId },
      status: In([MediaRequestStatus.APPROVED, MediaRequestStatus.COMPLETED]),
    },
  });
  const complete = requests.filter(
    (request) => request.status === MediaRequestStatus.COMPLETED
  ).length;
  if (complete === 0) {
    return media;
  }
  media.status =
    complete === requests.length
      ? MediaStatus.AVAILABLE
      : MediaStatus.PARTIALLY_AVAILABLE;
  return getRepository(Media).save(media);
};

/**
 * The status sync (job `thoth-sync`): sends approved requests Thoth has not got yet, and completes requests Thoth
 * reports available, with a `MEDIA_AVAILABLE` notification. A request is never moved back (a followed series that
 * gains a volume stays complete).
 */
export const syncSerialRequests = async (
  deps: SerialDeps = defaultDeps
): Promise<void> => {
  if ((!mangaEnabled() && !comicsEnabled()) || !thothConfigured()) {
    return;
  }
  const approved = await getRepository(MediaRequest).find({
    where: {
      type: In([MediaType.MANGA, MediaType.COMIC]),
      status: MediaRequestStatus.APPROVED,
    },
    relations: { media: true, requestedBy: true, modifiedBy: true },
    order: { id: 'ASC' },
  });

  for (const request of approved) {
    const serial = await loadSerial(request.id);
    if (!serial) {
      continue;
    }
    if (serial.thothRequestId == null) {
      await dispatchSerialRequest(request.id, deps);
      continue;
    }
    try {
      const found = await deps.thoth().getRequest(serial.thothRequestId);
      if (found.status !== 'available') {
        continue;
      }
      request.status = MediaRequestStatus.COMPLETED;
      await getRepository(MediaRequest).save(request);
      const media = await refreshMediaStatus(request.media.id);
      MediaRequest.sendNotification(
        request,
        media,
        Notification.MEDIA_AVAILABLE
      );
    } catch (error) {
      logger.error('Could not read a serial request from Thoth', {
        label: 'Serial Request',
        requestId: request.id,
        errorMessage: error.message,
      });
    }
  }
};
