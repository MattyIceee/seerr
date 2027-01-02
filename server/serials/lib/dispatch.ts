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
  type ThothEditionBody,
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
  logger.warn('Could not send a serial request to Thoth', {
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

/** The stored edition as Thoth's `edition`; `undefined` (left out) = Standard. */
export const thothEdition = (
  serial: Pick<
    SerialRequest,
    'editionSourceId' | 'editionName' | 'editionKind' | 'editionUnitCount'
  >
): ThothEditionBody | undefined =>
  serial.editionKind
    ? {
        ...(serial.editionSourceId ? { sourceId: serial.editionSourceId } : {}),
        name: serial.editionName ?? '',
        kind: serial.editionKind,
        ...(serial.editionUnitCount
          ? { unitCount: serial.editionUnitCount }
          : {}),
      }
    : undefined;

/**
 * Sends an approved manga or comic request to Thoth (idempotent: Thoth keys it on the Seerr request ID) and keeps
 * Thoth's IDs. Like Radarr and Sonarr requests, any error (Thoth refusing it or unreachable) fails the request and
 * notifies; an admin retries it.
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
    // An advanced requester's choice when Thoth still has it for this kind, else Thoth's first.
    const ofKind = <T extends { kind: string }>(
      all: T[],
      chosen: (item: T) => boolean
    ) =>
      all.find((item) => item.kind === kind && chosen(item)) ??
      all.find((item) => item.kind === kind);
    const folder = ofKind(
      folders,
      (candidate) => candidate.path === serial.thothRootFolder
    );
    const profile = ofKind(
      profiles,
      (candidate) => candidate.id === serial.thothProfileId
    );
    if (!folder || !profile) {
      await markFailed(request, `Thoth has no ${kind} root folder or profile`);
      return;
    }
    const edition = thothEdition(serial);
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
      ...(edition ? { edition } : {}),
    });
    serial.thothRequestId = created.id;
    serial.thothSeriesId = created.seriesId;
    await getRepository(SerialRequest).save(serial);
  } catch (error) {
    await markFailed(request, error.message);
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
 * The status sync (job `thoth-sync`): sends approved requests that were never sent (e.g. Seerr restarted first), and completes requests Thoth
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
