import { MediaType } from '@server/constants/media';
import type Media from '@server/entity/Media';

/**
 * The app path of a media item's page: `/movie/{tmdbId}`, `/tv/{tmdbId}` or
 * `/book/{hardcoverId}`.
 */
export const getMediaPath = (
  media: Pick<Media, 'mediaType' | 'tmdbId' | 'hardcoverId'>
): string =>
  media.mediaType === MediaType.BOOK
    ? `/${media.mediaType}/${media.hardcoverId}`
    : `/${media.mediaType}/${media.tmdbId}`;
