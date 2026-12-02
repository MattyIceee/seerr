import NabusAPI from '@server/books/api/nabus';
import { booksEnabled } from '@server/books/lib/switch';
import { MediaType } from '@server/constants/media';
import type { DownloadingItem } from '@server/lib/downloadtracker';
import { getSettings } from '@server/lib/settings';
import logger from '@server/logger';
import { uniqWith } from 'lodash';

export const updateNabusDownloads = async (
  currentDownloads: Record<number, DownloadingItem[]> = {}
): Promise<Record<number, DownloadingItem[]>> => {
  if (!booksEnabled()) {
    return currentDownloads;
  }

  const settings = getSettings();
  const filteredServers = uniqWith(settings.books.nabus, (nabusA, nabusB) => {
    return (
      nabusA.hostname === nabusB.hostname &&
      nabusA.port === nabusB.port &&
      nabusA.baseUrl === nabusB.baseUrl
    );
  });

  const downloads = { ...currentDownloads };

  await Promise.all(
    filteredServers.map(async (server) => {
      if (!server.syncEnabled) {
        return;
      }

      const nabus = new NabusAPI({
        apiKey: server.apiKey,
        url: NabusAPI.buildUrl(server),
      });

      try {
        const queueItems = await nabus.getQueue();
        const items = queueItems.map((item) => ({
          externalId: item.externalId ?? null,
          asin: item.asin ?? null,
          hardcoverBookId: item.hardcoverBookId ?? null,
          // nabus sends null while the time is unknown; new Date(null) would show 1970.
          estimatedCompletionTime: item.estimatedCompletionTime
            ? new Date(item.estimatedCompletionTime)
            : undefined,
          mediaType: MediaType.BOOK,
          size: item.size,
          sizeLeft: item.sizeLeft,
          status: item.status,
          timeLeft: item.timeLeft ?? '',
          title: item.title,
          downloadId: item.downloadId ?? '',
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

        downloads[server.id] = items;
        matchingServers.forEach((ms) => {
          if (ms.syncEnabled) {
            downloads[ms.id] = items;
          }
        });
      } catch {
        logger.error(`Unable to get queue from nabus server: ${server.name}`, {
          label: 'Download Tracker',
        });
      }
    })
  );

  return downloads;
};
