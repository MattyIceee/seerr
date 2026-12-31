import { MediaType } from '@server/constants/media';
import type Media from '@server/entity/Media';

/**
 * The app path of a media item's page: `/movie/{tmdbId}`, `/tv/{tmdbId}` or
 * `/book/{hardcoverId}`, `/manga/{mangaBakaId}` or `/comics/{comicVineId}`.
 */
export const getMediaPath = (
  media: Pick<Media, 'mediaType' | 'tmdbId' | 'hardcoverId'> &
    Partial<Pick<Media, 'externalId'>>
): string =>
  media.mediaType === MediaType.BOOK
    ? `/${media.mediaType}/${media.hardcoverId}`
    : media.mediaType === MediaType.MANGA
      ? `/manga/${media.externalId}`
      : media.mediaType === MediaType.COMIC
        ? `/comics/${media.externalId}`
        : `/${media.mediaType}/${media.tmdbId}`;
