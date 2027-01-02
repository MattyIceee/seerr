import { MediaType } from '@server/constants/media';
import { getRepository } from '@server/datasource';
import Issue from '@server/entity/Issue';
import Media from '@server/entity/Media';
import { MediaRequest } from '@server/entity/MediaRequest';
import MediaUnit from '@server/entity/serials/MediaUnit';
import SerialRequest from '@server/entity/serials/SerialRequest';
import { getSettings } from '@server/lib/settings';
import {
  externalSourceOf,
  type SerialMediaType,
} from '@server/serials/lib/serialRequest';
import { In, IsNull, Not } from 'typeorm';

/** A user as the Manage panel's request rows show them. */
interface SerialRequestUser {
  id: number;
  displayName: string;
  avatar?: string;
}

export interface SerialRequestInfo {
  id: number;
  status: number;
  createdAt: Date;
  /** For the Manage panel's request rows (`RequestBlock`). */
  updatedAt?: Date;
  type?: MediaType;
  is4k?: boolean;
  seasons?: never[];
  requestedBy: SerialRequestUser;
  modifiedBy?: SerialRequestUser | null;
  serialRequest:
    | (Pick<
        SerialRequest,
        'unitKind' | 'fromUnit' | 'toUnit' | 'extraUnits' | 'isLoose'
      > & {
        /** The collected edition requested (catalog plan §7); null = Standard. Left out by older callers. */
        edition?: SerialRequestEdition | null;
      })
    | null;
}

/** A request's collected edition, as the series page matches it to scriptorium's editions (by `sourceId`). */
export interface SerialRequestEdition {
  sourceId: string | null;
  name: string;
  kind: string;
  unitCount: number | null;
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
  /** Issues reported on the series (Manage panel, issue form). */
  issues?: Issue[];
  /** "Open in Thoth": Thoth's series page, when Thoth has the series and an External URL is set. */
  thothUrl?: string | null;
}

const userView = (user?: SerialRequestUser | null) =>
  user
    ? { id: user.id, displayName: user.displayName, avatar: user.avatar }
    : null;

const unitsOf = (serial?: SerialRequest) =>
  serial
    ? {
        unitKind: serial.unitKind,
        fromUnit: serial.fromUnit,
        toUnit: serial.toUnit,
        extraUnits: serial.extraUnits,
        isLoose: serial.isLoose,
        edition: serial.editionKind
          ? {
              sourceId: serial.editionSourceId ?? null,
              name: serial.editionName ?? '',
              kind: serial.editionKind,
              unitCount: serial.editionUnitCount ?? null,
            }
          : null,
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
    relations: { requestedBy: true, modifiedBy: true },
    order: { id: 'ASC' },
  });
  const issues = await getRepository(Issue).find({
    where: { media: { id: media.id } },
    relations: { createdBy: true },
    order: { id: 'ASC' },
  });
  const thothSeriesId = (
    await getRepository(SerialRequest).findOne({
      where: {
        request: { media: { id: media.id } },
        thothSeriesId: Not(IsNull()),
      },
      order: { id: 'DESC' },
    })
  )?.thothSeriesId;
  const externalUrl = getSettings().serials.thoth.externalUrl?.replace(
    /\/+$/,
    ''
  );
  const withUnits = await attachSerialRequests(requests);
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
      updatedAt: request.updatedAt,
      type: request.type,
      is4k: false,
      seasons: [],
      requestedBy: userView(request.requestedBy) as SerialRequestUser,
      modifiedBy: userView(request.modifiedBy),
      serialRequest: 'serialRequest' in request ? request.serialRequest : null,
    })),
    units: units.map(({ kind, number, status }) => ({ kind, number, status })),
    issues,
    thothUrl:
      externalUrl && thothSeriesId
        ? `${externalUrl}/series/?id=${thothSeriesId}`
        : null,
  };
};
