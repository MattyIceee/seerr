import { MediaRequestStatus, MediaType } from '@server/constants/media';
import { MediaRequest } from '@server/entity/MediaRequest';
import logger from '@server/logger';
import type { EntitySubscriberInterface, UpdateEvent } from 'typeorm';
import { EventSubscriber } from 'typeorm';

/**
 * Sends a manga or comic request to Thoth when an admin approves (or retries) it. It runs a moment after the update,
 * once the approving transaction has committed; the `thoth-sync` job sends anything this misses.
 */
@EventSubscriber()
export class SerialRequestSubscriber implements EntitySubscriberInterface<MediaRequest> {
  public listenTo(): typeof MediaRequest {
    return MediaRequest;
  }

  public afterUpdate(event: UpdateEvent<MediaRequest>): void {
    const entity = event.entity as MediaRequest | undefined;
    if (
      !entity ||
      (entity.type !== MediaType.MANGA && entity.type !== MediaType.COMIC) ||
      entity.status !== MediaRequestStatus.APPROVED ||
      event.databaseEntity?.status === MediaRequestStatus.APPROVED ||
      // Tests send requests themselves, with fake clients.
      process.env.NODE_ENV === 'test'
    ) {
      return;
    }
    const requestId = entity.id;
    setTimeout(() => {
      import('@server/serials/lib/dispatch')
        .then(({ dispatchSerialRequest }) => dispatchSerialRequest(requestId))
        .catch((error) =>
          logger.error('Failed to send an approved serial request to Thoth', {
            label: 'Serial Request',
            requestId,
            errorMessage: error.message,
          })
        );
    }, 1000).unref();
  }
}
