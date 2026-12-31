import { MediaRequestStatus } from '@server/constants/media';
import type { SerialRequestInfo } from '@server/serials/lib/mediaInfo';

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

/**
 * Which units the series' live requests already cover, so the request modal hides them (design §8.7). Numbers are
 * compared as numbers ("1/2" = 0.5), anything else by text.
 */
export const takenUnits = (requests: SerialRequestInfo[] = []) => {
  const live = requests
    .filter((request) => LIVE.includes(request.status))
    .map((request) => request.serialRequest)
    .filter((units): units is Units => !!units);
  const numeric = (unit: string) => {
    const fraction = unit.match(/^(\d+)\/(\d+)$/);
    return fraction
      ? Number(fraction[1]) / Number(fraction[2])
      : Number(unit.replace(/^0+(?=\d)/, ''));
  };
  const all = live.some(isWholeSeries);
  return {
    all,
    loose: all || live.some((units) => units.isLoose),
    has: (unit: string) =>
      all ||
      live.some((units) => {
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
      }),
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
