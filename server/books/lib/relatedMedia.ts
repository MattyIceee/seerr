import { MediaType } from '@server/constants/media';
import { getRepository } from '@server/datasource';
import Media from '@server/entity/Media';
import type { User } from '@server/entity/User';
import logger from '@server/logger';

export const getRelatedBookMedia = async (
  user: User | undefined,
  hardcoverIds: number[]
): Promise<Media[]> => {
  const ids = [...new Set(hardcoverIds)];

  if (ids.length === 0) {
    return [];
  }

  try {
    return await getRepository(Media)
      .createQueryBuilder('media')
      .leftJoinAndSelect(
        'media.watchlists',
        'watchlist',
        'media.id = watchlist.media AND watchlist.requestedBy = :userId',
        { userId: user?.id }
      )
      .leftJoinAndSelect('media.requests', 'request')
      .leftJoinAndSelect('request.requestedBy', 'requestedBy')
      .leftJoinAndSelect('request.modifiedBy', 'modifiedBy')
      .leftJoinAndSelect('media.editions', 'edition')
      .where('media.mediaType = :mediaType', { mediaType: MediaType.BOOK })
      .andWhere('media.hardcoverId IN (:...ids)', { ids })
      .getMany();
  } catch (error) {
    logger.error(error.message);
    return [];
  }
};
