import { MediaType } from '@server/constants/media';
import { getRepository } from '@server/datasource';
import Media from '@server/entity/Media';
import { MediaRequest } from '@server/entity/MediaRequest';
import MediaUnit from '@server/entity/serials/MediaUnit';
import SerialRequest from '@server/entity/serials/SerialRequest';
import {
  externalSourceOf,
  type SerialMediaType,
} from '@server/serials/lib/serialRequest';
import { In, IsNull, Not } from 'typeorm';

export interface SerialRequestInfo {
  id: number;
  status: number;
  createdAt: Date;
  requestedBy: { id: number; displayName: string };
  serialRequest: Pick<
    SerialRequest,
    'unitKind' | 'fromUnit' | 'toUnit' | 'extraUnits' | 'isLoose'
  > | null;
}

/** A volume, issue or loose-chapter range Kavita holds (`media_unit`). */
export interface SerialUnitInfo {
  kind: string;
  number: string;
  status: number;
}

export interface SerialMediaInfo {
  id: number;
  status: number;
  requests: SerialRequestInfo[];
  units: SerialUnitInfo[];
  /** Thoth adds new volumes/issues for this series (a request followed it). */
  following: boolean;
}

const unitsOf = (serial?: SerialRequest) =>
  serial
    ? {
        unitKind: serial.unitKind,
        fromUnit: serial.fromUnit,
        toUnit: serial.toUnit,
        extraUnits: serial.extraUnits,
        isLoose: serial.isLoose,
      }
    : null;

/** Adds each manga/comic request's units (`serialRequest`) to a request list; others are returned untouched. */
export const attachSerialRequests = async <
  T extends Pick<MediaRequest, 'id' | 'type'>,
>(
  requests: T[]
): Promise<
  (T | (T & { serialRequest: SerialRequestInfo['serialRequest'] }))[]
> => {
  const ids = requests
    .filter((r) => r.type === MediaType.MANGA || r.type === MediaType.COMIC)
    .map((r) => r.id);
  if (ids.length === 0) {
    return requests;
  }
  const serials = await getRepository(SerialRequest).find({
    where: { request: { id: In(ids) } },
    relations: { request: true },
  });
  const byRequest = new Map(serials.map((s) => [s.request.id, s]));
  return requests.map((request) =>
    ids.includes(request.id)
      ? Object.assign(request, {
          serialRequest: unitsOf(byRequest.get(request.id)),
        })
      : request
  );
};

/** Seerr's media row for a series and its requests, for the detail page. `undefined` before the first request. */
export const serialMediaInfo = async (
  type: SerialMediaType,
  seriesId: number
): Promise<SerialMediaInfo | undefined> => {
  const media = await getRepository(Media).findOne({
    where: {
      externalSource: externalSourceOf(type),
      externalId: String(seriesId),
    },
  });
  if (!media) {
    return undefined;
  }
  const requests = await getRepository(MediaRequest).find({
    where: { media: { id: media.id } },
    relations: { requestedBy: true },
    order: { id: 'ASC' },
  });
  const withUnits = await attachSerialRequests(requests);
  const following = await getRepository(SerialRequest).exists({
    where: {
      followFuture: true,
      thothSeriesId: Not(IsNull()),
      request: { media: { id: media.id } },
    },
  });
  const units = await getRepository(MediaUnit).find({
    where: { media: { id: media.id } },
    order: { id: 'ASC' },
  });
  return {
    id: media.id,
    status: media.status,
    requests: withUnits.map((request) => ({
      id: request.id,
      status: request.status,
      createdAt: request.createdAt,
      requestedBy: {
        id: request.requestedBy.id,
        displayName: request.requestedBy.displayName,
      },
      serialRequest: 'serialRequest' in request ? request.serialRequest : null,
    })),
    units: units.map(({ kind, number, status }) => ({ kind, number, status })),
    following,
  };
};
