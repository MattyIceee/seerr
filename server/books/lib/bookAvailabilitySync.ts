import KavitaAPI from '@server/books/api/kavita';
import { kavitaConfigured } from '@server/books/lib/kavitaSettings';
import { refreshBookStatus } from '@server/books/lib/status';
import { booksEnabled } from '@server/books/lib/switch';
import PlexAPI from '@server/api/plexapi';
import { MediaStatus, MediaType } from '@server/constants/media';
import { MediaServerType } from '@server/constants/server';
import { getRepository } from '@server/datasource';
import { User } from '@server/entity/User';
import Edition from '@server/entity/books/Edition';
import { getSettings } from '@server/lib/settings';
import logger from '@server/logger';

type CheckResult = 'exists' | 'missing' | 'unreachable';

export const isNotFound = (error: unknown): boolean => {
  const message = error instanceof Error ? error.message : String(error);
  const status =
    typeof (error as { statusCode?: unknown })?.statusCode === 'number'
      ? (error as { statusCode: number }).statusCode
      : typeof (error as { response?: { status?: unknown } })?.response
          ?.status === 'number'
        ? (error as { response: { status: number } }).response.status
        : 0;

  return status === 404 || message.includes('404');
};

class BookAvailabilitySync {
  public async run(): Promise<void> {
    if (!booksEnabled()) {
      return;
    }

    const settings = getSettings();
    const canCheckPlex =
      settings.main.mediaServerType === MediaServerType.PLEX;
    const canCheckKavita = kavitaConfigured(settings.books.kavita);

    if (!canCheckPlex && !canCheckKavita) {
      return;
    }

    let plexClient: PlexAPI | undefined;
    if (canCheckPlex) {
      const admin = await getRepository(User).findOne({
        select: { id: true, plexToken: true },
        where: { id: 1 },
      });

      if (admin?.plexToken) {
        plexClient = new PlexAPI({ plexToken: admin.plexToken });
      } else {
        logger.warn(
          'Plex admin token not configured. Skipping Plex book availability checks.',
          { label: 'Book Availability Sync' }
        );
      }
    }

    const kavitaClient = canCheckKavita
      ? new KavitaAPI(settings.books.kavita)
      : undefined;

    const editionRepository = getRepository(Edition);
    const editions = await editionRepository.find({
      where: {
        status: MediaStatus.AVAILABLE,
        media: { mediaType: MediaType.BOOK },
      },
      relations: { media: true },
    });

    for (const edition of editions) {
      if (!booksEnabled()) {
        return;
      }

      try {
        await this.syncEdition(edition, plexClient, kavitaClient);
      } catch (e) {
        logger.error('Failed to sync book edition availability', {
          label: 'Book Availability Sync',
          editionId: edition.id,
          hardcoverEditionId: edition.hardcoverEditionId,
          errorMessage: e.message,
        });
      }
    }
  }

  private async syncEdition(
    edition: Edition,
    plexClient: PlexAPI | undefined,
    kavitaClient: KavitaAPI | undefined
  ): Promise<void> {
    const checks: CheckResult[] = [];

    if (edition.ratingKey) {
      checks.push(await this.checkPlex(edition.ratingKey, plexClient));
    }

    if (edition.kavitaSeriesId != null) {
      checks.push(await this.checkKavita(edition.kavitaSeriesId, kavitaClient));
    }

    if (checks.length === 0) {
      return;
    }

    if (checks.includes('unreachable')) {
      logger.debug(
        'Skipping book edition availability change because a source is unreachable',
        {
          label: 'Book Availability Sync',
          hardcoverEditionId: edition.hardcoverEditionId,
          ratingKey: edition.ratingKey,
          kavitaSeriesId: edition.kavitaSeriesId,
        }
      );
      return;
    }

    if (!checks.every((result) => result === 'missing')) {
      return;
    }

    const media = await edition.media;
    edition.status = MediaStatus.DELETED;
    // Otherwise a new request for this edition looks already sent to nabus.
    edition.externalServiceId = null;
    edition.serviceId = null;
    await getRepository(Edition).save(edition);

    logger.info(
      `Book edition ${edition.hardcoverEditionId != null ? `[hc-${edition.hardcoverEditionId}]` : `[hcb-${media?.hardcoverId ?? 'unknown'} ${edition.format}]`} was not found in configured sources. Status changed to deleted.`,
      { label: 'Book Availability Sync' }
    );

    if (media?.id) {
      await refreshBookStatus(media.id);
    }
  }

  private async checkPlex(
    ratingKey: string,
    plexClient: PlexAPI | undefined
  ): Promise<CheckResult> {
    if (!plexClient) {
      return 'unreachable';
    }

    try {
      await plexClient.getMetadata(ratingKey);
      return 'exists';
    } catch (error) {
      if (isNotFound(error)) {
        return 'missing';
      }

      logger.debug('Plex book availability check failed; leaving edition unchanged', {
        label: 'Book Availability Sync',
        ratingKey,
        errorMessage: error instanceof Error ? error.message : String(error),
      });
      return 'unreachable';
    }
  }

  private async checkKavita(
    kavitaSeriesId: number,
    kavitaClient: KavitaAPI | undefined
  ): Promise<CheckResult> {
    if (!kavitaClient) {
      return 'unreachable';
    }

    try {
      const series = await kavitaClient.getSeries(kavitaSeriesId);
      return series ? 'exists' : 'missing';
    } catch (error) {
      logger.debug(
        'Kavita book availability check failed; leaving edition unchanged',
        {
          label: 'Book Availability Sync',
          kavitaSeriesId,
          errorMessage: error instanceof Error ? error.message : String(error),
        }
      );
      return 'unreachable';
    }
  }
}

const bookAvailabilitySync = new BookAvailabilitySync();

export default bookAvailabilitySync;
