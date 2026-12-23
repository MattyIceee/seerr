import NabusAPI, {
  type NabusFormat,
  type NabusRequestOptions,
} from '@server/books/api/nabus';
import { updateBookRequestStatus } from '@server/books/lib/bookRequest';
import { booksEnabled } from '@server/books/lib/switch';
import { MediaRequestStatus, MediaType } from '@server/constants/media';
import { MediaRequest } from '@server/entity/MediaRequest';
import Edition from '@server/entity/books/Edition';
import EditionRequest from '@server/entity/books/EditionRequest';
import type { NabusSettings } from '@server/lib/settings';
import { getSettings } from '@server/lib/settings';
import logger from '@server/logger';
import type {
  EntityManager,
  EntitySubscriberInterface,
  InsertEvent,
  RemoveEvent,
  UpdateEvent,
} from 'typeorm';
import { EventSubscriber, Not } from 'typeorm';

const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

const isNabusFormat = (format: unknown): format is NabusFormat =>
  format === 'audiobook' || format === 'ebook';

/** The nabus edition state for a file it has already imported. */
const NABUS_ACQUIRED = 'acquired';

@EventSubscriber()
export class BookRequestSubscriber implements EntitySubscriberInterface<MediaRequest> {
  private shouldHandle(
    request: MediaRequest | undefined
  ): request is MediaRequest {
    return !!request && request.type === MediaType.BOOK && booksEnabled();
  }

  private createClient(server: NabusSettings): NabusAPI {
    return new NabusAPI({
      apiKey: server.apiKey,
      url: NabusAPI.buildUrl(server),
    });
  }

  private async synchronizeStatus(
    request: MediaRequest,
    manager: EntityManager
  ): Promise<void> {
    const editionRequests = await manager.find(EditionRequest, {
      where: { request: { id: request.id } },
    });

    if (
      editionRequests.some(
        (edition) =>
          edition.status !== request.status &&
          edition.status !== MediaRequestStatus.COMPLETED
      )
    ) {
      await updateBookRequestStatus(request, manager);
    }
  }

  private requestOptions(
    request: MediaRequest,
    editionRequest: EditionRequest,
    server: NabusSettings
  ): NabusRequestOptions {
    if (
      !Number.isInteger(request.media?.id) ||
      !Number.isInteger(request.media.hardcoverId) ||
      (request.media.hardcoverId ?? 0) <= 0
    ) {
      throw new Error('Book request is missing its media or Hardcover book ID');
    }

    const hasEditionId =
      Number.isInteger(editionRequest.hardcoverEditionId) &&
      (editionRequest.hardcoverEditionId ?? 0) > 0;
    // nabus rejects an ASIN on an ebook; rows saved before that rule may still carry one.
    const hasAsin =
      editionRequest.format === 'audiobook' &&
      typeof editionRequest.asin === 'string' &&
      editionRequest.asin.length > 0;

    if (
      !isNabusFormat(editionRequest.format) ||
      (editionRequest.format === 'ebook' && !hasEditionId) ||
      (editionRequest.format === 'audiobook' && !hasEditionId && !hasAsin)
    ) {
      throw new Error('Edition request is missing a valid edition or format');
    }

    const profileId =
      editionRequest.format === 'audiobook'
        ? server.audiobookProfileId
        : server.ebookProfileId;
    const rootFolder =
      editionRequest.format === 'audiobook'
        ? server.audiobookRootFolder
        : server.ebookRootFolder;

    if (!Number.isInteger(profileId) || profileId <= 0 || !rootFolder) {
      throw new Error(
        `The default nabus server is missing the ${editionRequest.format} profile or root folder`
      );
    }

    return {
      hardcoverBookId: request.media.hardcoverId as number,
      ...(hasEditionId
        ? { hardcoverEditionId: editionRequest.hardcoverEditionId as number }
        : {}),
      ...(hasAsin ? { asin: editionRequest.asin as string } : {}),
      format: editionRequest.format,
      rootFolder,
      profileId,
      seerrRequestId: editionRequest.id,
    };
  }

  private async markFailed(
    request: MediaRequest,
    editionRequest: EditionRequest,
    manager: EntityManager,
    error: unknown
  ): Promise<void> {
    logger.error('Failed to dispatch book edition request to nabus', {
      label: 'Book Request',
      requestId: request.id,
      editionRequestId: editionRequest.id,
      mediaId: request.media?.id,
      errorMessage: errorMessage(error),
    });

    try {
      request.status = MediaRequestStatus.FAILED;
      await updateBookRequestStatus(request, manager);
    } catch (statusError) {
      logger.error('Failed to mark book request as FAILED', {
        label: 'Book Request',
        requestId: request.id,
        editionRequestId: editionRequest.id,
        errorMessage: errorMessage(statusError),
      });
    }
  }

  /** Idempotent: skips editions already sent to nabus and editions that are not approved. */
  public async dispatch(
    request: MediaRequest,
    manager: EntityManager
  ): Promise<void> {
    const server = getSettings().books.nabus.find((nabus) => nabus.isDefault);

    if (!server) {
      logger.warn(
        'No default nabus server configured, skipping book request processing',
        {
          label: 'Book Request',
          requestId: request.id,
          mediaId: request.media?.id,
        }
      );
      return;
    }

    const nabus = this.createClient(server);
    const editionRequests = await manager.find(EditionRequest, {
      where: { request: { id: request.id } },
      order: { id: 'ASC' },
    });

    for (const editionRequest of editionRequests) {
      if (request.status !== MediaRequestStatus.APPROVED) {
        return;
      }

      if (editionRequest.status !== MediaRequestStatus.APPROVED) {
        continue;
      }

      try {
        const hasEditionId =
          Number.isInteger(editionRequest.hardcoverEditionId) &&
          (editionRequest.hardcoverEditionId ?? 0) > 0;
        const edition = hasEditionId
          ? await manager.findOne(Edition, {
              where: {
                media: { id: request.media.id },
                hardcoverEditionId: editionRequest.hardcoverEditionId ?? 0,
                format: editionRequest.format,
              },
            })
          : null;

        if (hasEditionId && !edition) {
          throw new Error('Local edition data not found');
        }

        if ((edition ?? editionRequest).externalServiceId != null) {
          continue;
        }

        const options = this.requestOptions(request, editionRequest, server);
        const dispatched = await nabus.addRequest(options);

        if (!Number.isInteger(dispatched.id) || dispatched.id <= 0) {
          throw new Error('nabus returned an invalid request ID');
        }

        const target = edition ?? editionRequest;
        target.externalServiceId = dispatched.id;
        target.serviceId = server.id;

        if (dispatched.status === NABUS_ACQUIRED) {
          // Already in the library: nothing will be downloaded for it.
          editionRequest.status = MediaRequestStatus.COMPLETED;
          await manager.save(editionRequest);
        }

        await manager.save(target);

        logger.info('Sent book edition request to nabus', {
          label: 'Book Request',
          requestId: request.id,
          editionRequestId: editionRequest.id,
          nabusRequestId: dispatched.id,
          serviceId: server.id,
        });
      } catch (error) {
        await this.markFailed(request, editionRequest, manager, error);
        return;
      }
    }
  }

  /** nabus answers two requests for one ASIN with the same edition. */
  private async isSharedInNabus(
    request: MediaRequest,
    editionRequest: EditionRequest,
    manager: EntityManager
  ): Promise<boolean> {
    const others = await manager.count(EditionRequest, {
      where: {
        externalServiceId: editionRequest.externalServiceId as number,
        serviceId: editionRequest.serviceId as number,
        status: Not(MediaRequestStatus.DECLINED),
        request: { id: Not(request.id) },
      },
    });

    return others > 0;
  }

  private async cancel(
    request: MediaRequest,
    manager: EntityManager
  ): Promise<void> {
    const editionRequests = await manager.find(EditionRequest, {
      where: { request: { id: request.id } },
      order: { id: 'ASC' },
    });
    const servers = getSettings().books.nabus;

    for (const editionRequest of editionRequests) {
      try {
        const target =
          editionRequest.hardcoverEditionId != null
            ? await manager.findOne(Edition, {
                where: {
                  media: { id: request.media.id },
                  hardcoverEditionId: editionRequest.hardcoverEditionId,
                  format: editionRequest.format,
                },
              })
            : editionRequest;

        if (!target || target.externalServiceId == null) {
          continue;
        }

        if (
          target === editionRequest &&
          (await this.isSharedInNabus(request, editionRequest, manager))
        ) {
          continue;
        }

        const server = servers.find((nabus) => nabus.id === target.serviceId);

        if (!server) {
          throw new Error('The originating nabus server is not configured');
        }

        await this.createClient(server).cancelRequest(
          target.externalServiceId
        );

        target.externalServiceId = null;
        target.serviceId = null;
        await manager.save(target);
      } catch (error) {
        logger.error('Failed to cancel book edition request in nabus', {
          label: 'Book Request',
          requestId: request.id,
          editionRequestId: editionRequest.id,
          mediaId: request.media?.id,
          errorMessage: errorMessage(error),
        });
      }
    }
  }

  private async processRequest(
    request: MediaRequest,
    manager: EntityManager
  ): Promise<void> {
    await this.synchronizeStatus(request, manager);

    if (request.status === MediaRequestStatus.APPROVED) {
      await this.dispatch(request, manager);
    } else if (request.status === MediaRequestStatus.DECLINED) {
      await this.cancel(request, manager);
    }
  }

  public async afterInsert(event: InsertEvent<MediaRequest>): Promise<void> {
    if (!this.shouldHandle(event.entity)) {
      return;
    }

    try {
      await this.processRequest(event.entity, event.manager);
    } catch (error) {
      logger.error('Error while processing inserted book request', {
        label: 'Book Request',
        requestId: event.entity.id,
        errorMessage: errorMessage(error),
      });
    }
  }

  public async afterUpdate(event: UpdateEvent<MediaRequest>): Promise<void> {
    const request = event.entity as MediaRequest | undefined;
    if (!this.shouldHandle(request)) {
      return;
    }

    try {
      await this.processRequest(request, event.manager);
    } catch (error) {
      logger.error('Error while processing updated book request', {
        label: 'Book Request',
        requestId: request.id,
        errorMessage: errorMessage(error),
      });
    }
  }

  public async beforeRemove(event: RemoveEvent<MediaRequest>): Promise<void> {
    const request = event.entity as MediaRequest | undefined;
    if (!this.shouldHandle(request)) {
      return;
    }

    try {
      await this.cancel(request, event.manager);
    } catch (error) {
      logger.error('Error while cancelling removed book request', {
        label: 'Book Request',
        requestId: request.id,
        errorMessage: errorMessage(error),
      });
    }
  }

  public listenTo(): typeof MediaRequest {
    return MediaRequest;
  }
}

/**
 * Sends a book request's approved editions to nabus. B-12 calls this after it saves the edition rows: the
 * MediaRequest insert hook fires before those rows exist, and adding editions never saves the parent request.
 */
export const dispatchApprovedBookEditions = async (
  request: MediaRequest,
  manager: EntityManager
): Promise<void> => {
  try {
    await new BookRequestSubscriber().dispatch(request, manager);
  } catch (error) {
    logger.error('Error while dispatching book request editions', {
      label: 'Book Request',
      requestId: request.id,
      errorMessage: errorMessage(error),
    });
  }
};
