import NabusAPI from '@server/books/api/nabus';
import { booksEnabled } from '@server/books/lib/switch';
import { MediaType } from '@server/constants/media';
import type { DownloadingItem } from '@server/lib/downloadtracker';
import { getSettings } from '@server/lib/settings';
import logger from '@server/logger';
import { uniqWith } from 'lodash';

export const updateNabusDownloads = async (): Promise<
  Record<number, DownloadingItem[]>
> => {
  if (!booksEnabled()) {
    return {};
  }

  const settings = getSettings();
  const filteredServers = uniqWith(settings.books.nabus, (nabusA, nabusB) => {
    return (
      nabusA.hostname === nabusB.hostname &&
      nabusA.port === nabusB.port &&
      nabusA.baseUrl === nabusB.baseUrl
    );
  });

  const downloads = await Promise.all(
    filteredServers.map(async (server) => {
      if (!server.syncEnabled) {
        return [];
      }

      const nabus = new NabusAPI({
        apiKey: server.apiKey,
        url: NabusAPI.buildUrl(server),
      });

      try {
        const queueItems = await nabus.getQueue();
        const items = queueItems.map((item) => ({
          externalId: item.externalId,
          estimatedCompletionTime: new Date(item.estimatedCompletionTime),
          mediaType: MediaType.BOOK,
          size: item.size,
          sizeLeft: item.sizeLeft,
          status: item.status,
          timeLeft: item.timeLeft,
          title: item.title,
          downloadId: item.downloadId,
        }));

        if (queueItems.length > 0) {
          logger.debug(
            `Found ${queueItems.length} item(s) in progress on nabus server: ${server.name}`,
            { label: 'Download Tracker' }
          );
        }

        const matchingServers = settings.books.nabus.filter(
          (ns) =>
            ns.hostname === server.hostname &&
            ns.port === server.port &&
            ns.baseUrl === server.baseUrl &&
            ns.id !== server.id
        );

        if (matchingServers.length > 0) {
          logger.debug(
            `Matching download data to ${matchingServers.length} other nabus server(s)`,
            { label: 'Download Tracker' }
          );
        }

        return [
          [server.id, items] as const,
          ...matchingServers
            .filter((ms) => ms.syncEnabled)
            .map((ms) => [ms.id, items] as const),
        ];
      } catch {
        logger.error(`Unable to get queue from nabus server: ${server.name}`, {
          label: 'Download Tracker',
        });
        return [];
      }
    })
  );

  return Object.fromEntries(downloads.flat());
};
