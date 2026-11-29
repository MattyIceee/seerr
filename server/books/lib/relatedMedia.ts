import type {
  BookEditionRequest,
  BookMedia,
} from '@server/books/interfaces/book';
import { MediaType } from '@server/constants/media';
import { getRepository } from '@server/datasource';
import Media from '@server/entity/Media';
import type { User } from '@server/entity/User';
import EditionRequest from '@server/entity/books/EditionRequest';
import logger from '@server/logger';

export const getRelatedBookMedia = async (
  user: User | undefined,
  hardcoverIds: number[]
): Promise<BookMedia[]> => {
  const mediaRepository = getRepository(Media);
  const uniqueIds = [...new Set(hardcoverIds)];

  try {
    if (uniqueIds.length === 0) {
      return [];
    }

    const media = await mediaRepository
      .createQueryBuilder('media')
      .leftJoinAndSelect(
        'media.watchlists',
        'watchlist',
        'media.id = watchlist.media and watchlist.requestedBy = :userId',
        { userId: user?.id }
      )
      .leftJoinAndSelect('media.editions', 'edition')
      .leftJoinAndSelect('media.requests', 'request')
      .leftJoinAndSelect('request.requestedBy', 'requestedBy')
      .leftJoinAndSelect('request.modifiedBy', 'modifiedBy')
      .leftJoinAndSelect('request.seasons', 'season')
      .where('media.mediaType = :mediaType', { mediaType: MediaType.BOOK })
      .andWhere('media.hardcoverId IN (:...hardcoverIds)', {
        hardcoverIds: uniqueIds,
      })
      .orderBy('media.hardcoverId', 'ASC')
      .addOrderBy('edition.hardcoverEditionId', 'ASC')
      .getMany();

    const requestIds = media.flatMap((item) =>
      (item.requests ?? []).map((request) => request.id)
    );
    const editionRequests = requestIds.length
      ? await getRepository(EditionRequest)
          .createQueryBuilder('editionRequest')
          .innerJoinAndSelect('editionRequest.request', 'request')
          .where('request.id IN (:...requestIds)', { requestIds })
          .orderBy('editionRequest.id', 'ASC')
          .getMany()
      : [];
    const editionRequestsByRequest = new Map<number, BookEditionRequest[]>();

    for (const editionRequest of editionRequests) {
      const { request, ...editionRequestData } = editionRequest;
      const requestEditionRequests =
        editionRequestsByRequest.get(request.id) ?? [];
      requestEditionRequests.push(editionRequestData);
      editionRequestsByRequest.set(request.id, requestEditionRequests);
    }

    return media.map((item) => {
      const filtered = item.filter(user) as BookMedia;
      filtered.requests = (filtered.requests ?? []).map((request) =>
        Object.assign(request, {
          editionRequests: editionRequestsByRequest.get(request.id) ?? [],
        })
      );
      return filtered;
    });
  } catch (error) {
    logger.error(error.message);
    return [];
  }
};
