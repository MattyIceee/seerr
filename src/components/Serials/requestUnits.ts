import { MediaRequestStatus, MediaStatus } from '@server/constants/media';
import type {
  SerialRequestInfo,
  SerialUnitInfo,
} from '@server/serials/lib/mediaInfo';

type Units = NonNullable<SerialRequestInfo['serialRequest']>;

/** What a request asks for, in words: "1–10", "5+", "All", plus extras and "In progress". */
export const describeUnits = (units: Units | null | undefined): string => {
  if (!units) {
    return '';
  }
  const parts: string[] = [];
  if (units.fromUnit && units.toUnit) {
    parts.push(
      units.fromUnit === units.toUnit
        ? units.fromUnit
        : `${units.fromUnit}–${units.toUnit}`
    );
  } else if (units.fromUnit) {
    parts.push(`${units.fromUnit}+`);
  }
  parts.push(...units.extraUnits);
  return parts.join(', ');
};

/** A request that asks for the whole series (and so every unit). */
export const isWholeSeries = (units: Units | null | undefined) =>
  !!units &&
  !units.fromUnit &&
  !units.toUnit &&
  units.extraUnits.length === 0 &&
  !units.isLoose;

const LIVE = [
  MediaRequestStatus.PENDING,
  MediaRequestStatus.APPROVED,
  MediaRequestStatus.COMPLETED,
];

/** Numbers are compared as numbers ("1/2" = 0.5, "007" = 7), anything else by text. */
const numeric = (unit: string) => {
  const fraction = unit.match(/^(\d+)\/(\d+)$/);
  return fraction
    ? Number(fraction[1]) / Number(fraction[2])
    : Number(unit.replace(/^0+(?=\d)/, ''));
};

/** Whether one request's units include `unit` (a whole-series request includes every unit). */
const covers = (units: Units, unit: string) => {
  if (isWholeSeries(units)) {
    return true;
  }
  if (
    units.extraUnits.some(
      (extra) => numeric(extra) === numeric(unit) || extra === unit
    )
  ) {
    return true;
  }
  if (!units.fromUnit) {
    return false;
  }
  const value = numeric(unit);
  const from = numeric(units.fromUnit);
  const to = units.toUnit ? numeric(units.toUnit) : Infinity;
  return !Number.isNaN(value) && value >= from && value <= to;
};

/** A later status wins: completed over approved over pending. */
const STATUS_ORDER = [
  MediaRequestStatus.PENDING,
  MediaRequestStatus.APPROVED,
  MediaRequestStatus.COMPLETED,
];

const best = (statuses: MediaRequestStatus[]) =>
  statuses.sort((a, b) => STATUS_ORDER.indexOf(b) - STATUS_ORDER.indexOf(a))[0];

/** Whether a request is for this edition: `undefined` = Standard (no edition), else scriptorium's edition id. */
export const isForEdition = (
  units: Units | null | undefined,
  edition?: string
) =>
  edition === undefined
    ? !units?.edition
    : units?.edition?.sourceId === edition;

/**
 * Which units the series' live requests already cover or Kavita already holds, so the request modal shows them on
 * and disabled (design §8.7), and the status of each (for its badge; a unit in Kavita counts as completed).
 * Each collected edition is its own set of units (catalog plan §7): only requests for `edition` count (left out =
 * Standard), and Kavita's units are Standard's (its scanner skips edition folders).
 */
export const takenUnits = (
  requests: SerialRequestInfo[] = [],
  units: SerialUnitInfo[] = [],
  edition?: string
) => {
  const held =
    edition === undefined
      ? units.filter((unit) => unit.status === MediaStatus.AVAILABLE)
      : [];
  const inKavita = (unit: string) =>
    held.some(
      (row) =>
        row.kind !== 'chapter' &&
        (row.number === unit || numeric(row.number) === numeric(unit))
    );
  const looseInKavita = held.some((row) => row.kind === 'chapter');
  const live = requests
    .filter((request) => LIVE.includes(request.status))
    .filter(
      (request): request is SerialRequestInfo & { serialRequest: Units } =>
        !!request.serialRequest
    )
    .filter((request) => isForEdition(request.serialRequest, edition));
  const all = live.some((request) => isWholeSeries(request.serialRequest));
  const statusOf = (unit: string): MediaRequestStatus | undefined =>
    inKavita(unit)
      ? MediaRequestStatus.COMPLETED
      : best(
          live
            .filter((request) => covers(request.serialRequest, unit))
            .map((request) => request.status)
        );
  const looseStatus = (): MediaRequestStatus | undefined =>
    looseInKavita
      ? MediaRequestStatus.COMPLETED
      : best(
          live
            .filter(
              (request) =>
                request.serialRequest.isLoose ||
                isWholeSeries(request.serialRequest)
            )
            .map((request) => request.status)
        );
  return {
    all,
    loose: looseStatus() !== undefined,
    /** Kavita holds this volume or issue. */
    available: inKavita,
    /** Kavita holds loose chapters (the "TBD volume"). */
    looseAvailable: looseInKavita,
    has: (unit: string) => statusOf(unit) !== undefined,
    statusOf,
    looseStatus,
  };
};

/** Chosen units as one range when they are consecutive in the list, else as a list. */
export const toRequestUnits = (chosen: string[], ordered: string[]) => {
  const positions = chosen
    .map((unit) => ordered.indexOf(unit))
    .sort((a, b) => a - b);
  const consecutive = positions.every(
    (position, index) => index === 0 || position === positions[index - 1] + 1
  );
  if (positions.length > 1 && consecutive) {
    return {
      fromUnit: ordered[positions[0]],
      toUnit: ordered[positions[positions.length - 1]],
      extraUnits: [],
    };
  }
  return {
    fromUnit: null,
    toUnit: null,
    extraUnits: positions.map((position) => ordered[position]),
  };
};
