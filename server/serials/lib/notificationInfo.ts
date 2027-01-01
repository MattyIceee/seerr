import { MediaType } from '@server/constants/media';
import { getRepository } from '@server/datasource';
import type Media from '@server/entity/Media';
import SerialRequest from '@server/entity/serials/SerialRequest';
import { createSerialsClient } from '@server/serials/api/scriptorium';
import { truncate } from 'lodash';

/** What a request asks for, in words: "1–10", "5 onwards", "All", plus extras and "In progress". */
export const describeUnits = (
  serial: Pick<
    SerialRequest,
    'fromUnit' | 'toUnit' | 'extraUnits' | 'isLoose'
  > | null
): string => {
  if (!serial) {
    return 'All';
  }
  const parts: string[] = [];
  if (serial.fromUnit && serial.toUnit) {
    parts.push(`${serial.fromUnit}–${serial.toUnit}`);
  } else if (serial.fromUnit) {
    parts.push(`${serial.fromUnit} onwards`);
  } else if (!serial.extraUnits.length && !serial.isLoose) {
    parts.push('All');
  }
  parts.push(...serial.extraUnits);
  if (serial.isLoose) {
    parts.push('In progress');
  }
  return parts.join(', ');
};

const plainText = (text?: string | null) =>
  (text ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Subject, message, cover and the requested units of a manga or comic request's notification. */
/** A manga or comic series' name ("One Piece (1997)"), description and cover, for notifications. */
export const getSerialTitle = async (
  media: Pick<Media, 'mediaType' | 'externalId'>
) => {
  const client = createSerialsClient();
  const id = Number(media.externalId);
  let subject = media.externalId ?? '';
  let description: string | null | undefined;
  let image: string | undefined;

  if (media.mediaType === MediaType.MANGA) {
    const series = await client.getMangaSeries(id);
    if (series) {
      subject = series.year ? `${series.title} (${series.year})` : series.title;
      description = series.description;
      image =
        series.cover?.large ??
        series.cover?.medium ??
        series.cover?.original ??
        undefined;
    }
  } else {
    const series = await client.getComicSeries(id);
    if (series) {
      subject = series.displayName;
      description = series.description;
      image = series.image ?? undefined;
    }
  }
  return { subject, description, image };
};

export const getSerialNotificationInfo = async (
  media: Media,
  requestId: number
) => {
  const { subject, description, image } = await getSerialTitle(media);
  const serial = await getRepository(SerialRequest).findOne({
    where: { request: { id: requestId } },
  });

  return {
    subject,
    message: truncate(plainText(description), {
      length: 500,
      separator: /\s/,
      omission: '…',
    }),
    image,
    extra: [
      {
        name:
          media.mediaType === MediaType.COMIC
            ? 'Requested Issues'
            : 'Requested Volumes',
        value: describeUnits(serial),
      },
    ],
  };
};
