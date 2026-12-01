import type { BookEditionRequest } from '@server/books/interfaces/book';
import { MediaType } from '@server/constants/media';
import dataSource from '@server/datasource';
import type { MediaRequest } from '@server/entity/MediaRequest';
import Edition from '@server/entity/books/Edition';
import EditionRequest from '@server/entity/books/EditionRequest';
import { In, type EntityManager } from 'typeorm';

/**
 * Adds `editionRequests` (with each edition's availability status) to the book
 * requests in a list. Requests of any other type are returned untouched.
 */
export const attachBookEditionRequests = async <
  T extends Pick<MediaRequest, 'id' | 'type' | 'media'>,
>(
  requests: T[],
  manager: EntityManager = dataSource.manager
): Promise<(T | (T & { editionRequests: BookEditionRequest[] }))[]> => {
  const bookRequests = requests.filter(
    (request) => request.type === MediaType.BOOK
  );

  if (bookRequests.length === 0) {
    return requests;
  }

  const editionRequests = await manager.find(EditionRequest, {
    where: { request: { id: In(bookRequests.map((request) => request.id)) } },
    relations: { request: true },
    order: { id: 'ASC' },
  });
  const editionStatuses = new Map<string, Edition['status']>();

  for (const mediaId of new Set(bookRequests.map((r) => r.media?.id))) {
    if (mediaId == null) {
      continue;
    }

    const editions = await manager.find(Edition, {
      where: { media: { id: mediaId } },
    });

    for (const edition of editions) {
      if (edition.hardcoverEditionId == null) {
        continue;
      }
      editionStatuses.set(
        `${mediaId}:${edition.hardcoverEditionId}`,
        edition.status
      );
    }
  }

  return requests.map((request) => {
    if (request.type !== MediaType.BOOK) {
      return request;
    }

    return Object.assign(request, {
      editionRequests: editionRequests
        .filter((editionRequest) => editionRequest.request.id === request.id)
        .map((editionRequest): BookEditionRequest => {
          const mapped: Partial<EditionRequest> = { ...editionRequest };
          delete mapped.request;

          return {
            ...(mapped as BookEditionRequest),
            editionStatus: editionStatuses.get(
              `${request.media?.id}:${editionRequest.hardcoverEditionId}`
            ),
          };
        }),
    });
  });
};
