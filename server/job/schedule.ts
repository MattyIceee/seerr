import { kavitaConfigured } from '@server/books/lib/kavitaSettings';
import {
  jellyfinAudiobooksFullScanner,
  jellyfinAudiobooksRecentScanner,
} from '@server/books/scanners/jellyfinAudiobooks';
import {
  kavitaFullScanner,
  kavitaRecentScanner,
} from '@server/books/scanners/kavita';
import {
  plexAudiobooksFullScanner,
  plexAudiobooksRecentScanner,
} from '@server/books/scanners/plexAudiobooks';
import { MediaServerType } from '@server/constants/server';
import blocklistedTagsProcessor from '@server/job/blocklistedTagsProcessor';
import availabilitySync from '@server/lib/availabilitySync';
import downloadTracker from '@server/lib/downloadtracker';
import ImageProxy from '@server/lib/imageproxy';
import refreshToken from '@server/lib/refreshToken';
import {
  jellyfinFullScanner,
  jellyfinRecentScanner,
} from '@server/lib/scanners/jellyfin';
import { plexFullScanner, plexRecentScanner } from '@server/lib/scanners/plex';
import { radarrScanner } from '@server/lib/scanners/radarr';
import { sonarrScanner } from '@server/lib/scanners/sonarr';
import type { JobId } from '@server/lib/settings';
import { getSettings } from '@server/lib/settings';
import watchlistSync from '@server/lib/watchlistsync';
import logger from '@server/logger';
import { syncSerialRequests } from '@server/serials/lib/dispatch';
import { SERIAL_IMAGE_CACHE_KEYS } from '@server/serials/lib/imageProxies';
import { kavitaSerialsScanner } from '@server/serials/scanners/kavita';
import schedule from 'node-schedule';

interface ScheduledJob {
  id: JobId;
  job: schedule.Job;
  name: string;
  type: 'process' | 'command';
  interval: 'seconds' | 'minutes' | 'hours' | 'days' | 'fixed';
  cronSchedule: string;
  running?: () => boolean;
  cancelFn?: () => void;
}

export const scheduledJobs: ScheduledJob[] = [];

export const startJobs = (): void => {
  // Reruns once a media server is set after boot
  scheduledJobs.forEach((scheduledJob) => scheduledJob.job.cancel());
  scheduledJobs.length = 0;

  const jobs = getSettings().jobs;
  const mediaServerType = getSettings().main.mediaServerType;

  if (mediaServerType === MediaServerType.PLEX) {
    // Run recently added plex scan every 5 minutes
    scheduledJobs.push({
      id: 'plex-recently-added-scan',
      name: 'Plex Recently Added Scan',
      type: 'process',
      interval: 'minutes',
      cronSchedule: jobs['plex-recently-added-scan'].schedule,
      job: schedule.scheduleJob(
        jobs['plex-recently-added-scan'].schedule,
        () => {
          logger.info('Starting scheduled job: Plex Recently Added Scan', {
            label: 'Jobs',
          });
          plexRecentScanner.run();
        }
      ),
      running: () => plexRecentScanner.status().running,
      cancelFn: () => plexRecentScanner.cancel(),
    });

    // Run full plex scan every 24 hours
    scheduledJobs.push({
      id: 'plex-full-scan',
      name: 'Plex Full Library Scan',
      type: 'process',
      interval: 'hours',
      cronSchedule: jobs['plex-full-scan'].schedule,
      job: schedule.scheduleJob(jobs['plex-full-scan'].schedule, () => {
        logger.info('Starting scheduled job: Plex Full Library Scan', {
          label: 'Jobs',
        });
        plexFullScanner.run();
      }),
      running: () => plexFullScanner.status().running,
      cancelFn: () => plexFullScanner.cancel(),
    });

    if (getSettings().books.enabled) {
      scheduledJobs.push({
        id: 'plex-audiobooks-recently-added',
        name: 'Plex Audiobooks Recently Added Scan',
        type: 'process',
        interval: 'minutes',
        cronSchedule: jobs['plex-audiobooks-recently-added'].schedule,
        job: schedule.scheduleJob(
          jobs['plex-audiobooks-recently-added'].schedule,
          () => {
            logger.info(
              'Starting scheduled job: Plex Audiobooks Recently Added Scan',
              {
                label: 'Jobs',
              }
            );
            plexAudiobooksRecentScanner.run();
          }
        ),
        running: () => plexAudiobooksRecentScanner.status().running,
        cancelFn: () => plexAudiobooksRecentScanner.cancel(),
      });

      scheduledJobs.push({
        id: 'plex-audiobooks-full-scan',
        name: 'Plex Audiobooks Full Library Scan',
        type: 'process',
        interval: 'hours',
        cronSchedule: jobs['plex-audiobooks-full-scan'].schedule,
        job: schedule.scheduleJob(
          jobs['plex-audiobooks-full-scan'].schedule,
          () => {
            logger.info(
              'Starting scheduled job: Plex Audiobooks Full Library Scan',
              {
                label: 'Jobs',
              }
            );
            plexAudiobooksFullScanner.run();
          }
        ),
        running: () => plexAudiobooksFullScanner.status().running,
        cancelFn: () => plexAudiobooksFullScanner.cancel(),
      });
    }

    if (
      getSettings().books.enabled &&
      kavitaConfigured(getSettings().books.kavita)
    ) {
      scheduledJobs.push({
        id: 'kavita-recently-added',
        name: 'Kavita Recently Added Scan',
        type: 'process',
        interval: 'minutes',
        cronSchedule: jobs['kavita-recently-added'].schedule,
        job: schedule.scheduleJob(
          jobs['kavita-recently-added'].schedule,
          () => {
            logger.info('Starting scheduled job: Kavita Recently Added Scan', {
              label: 'Jobs',
            });
            kavitaRecentScanner.run();
          }
        ),
        running: () => kavitaRecentScanner.status().running,
        cancelFn: () => kavitaRecentScanner.cancel(),
      });

      scheduledJobs.push({
        id: 'kavita-full-scan',
        name: 'Kavita Full Library Scan',
        type: 'process',
        interval: 'hours',
        cronSchedule: jobs['kavita-full-scan'].schedule,
        job: schedule.scheduleJob(jobs['kavita-full-scan'].schedule, () => {
          logger.info('Starting scheduled job: Kavita Full Library Scan', {
            label: 'Jobs',
          });
          kavitaFullScanner.run();
        }),
        running: () => kavitaFullScanner.status().running,
        cancelFn: () => kavitaFullScanner.cancel(),
      });
    }

    // Fork: manga and comic requests to and from Thoth; does nothing while both sections are off.
    scheduledJobs.push({
      id: 'thoth-sync',
      name: 'Thoth Sync',
      type: 'process',
      interval: 'minutes',
      cronSchedule: jobs['thoth-sync'].schedule,
      job: schedule.scheduleJob(jobs['thoth-sync'].schedule, () => {
        syncSerialRequests().catch((error) =>
          logger.error('Thoth sync failed', {
            label: 'Jobs',
            errorMessage: error.message,
          })
        );
      }),
    });

    if (kavitaConfigured(getSettings().books.kavita)) {
      scheduledJobs.push({
        id: 'kavita-serials-scan',
        name: 'Kavita Manga & Comics Scan',
        type: 'process',
        interval: 'minutes',
        cronSchedule: jobs['kavita-serials-scan'].schedule,
        job: schedule.scheduleJob(jobs['kavita-serials-scan'].schedule, () => {
          kavitaSerialsScanner.run();
        }),
        running: () => kavitaSerialsScanner.status().running,
        cancelFn: () => kavitaSerialsScanner.cancel(),
      });
    }

    scheduledJobs.push({
      id: 'plex-refresh-token',
      name: 'Plex Refresh Token',
      type: 'process',
      interval: 'fixed',
      cronSchedule: jobs['plex-refresh-token'].schedule,
      job: schedule.scheduleJob(jobs['plex-refresh-token'].schedule, () => {
        logger.info('Starting scheduled job: Plex Refresh Token', {
          label: 'Jobs',
        });
        refreshToken.run();
      }),
    });

    // Watchlist Sync
    scheduledJobs.push({
      id: 'plex-watchlist-sync',
      name: 'Plex Watchlist Sync',
      type: 'process',
      interval: 'minutes',
      cronSchedule: jobs['plex-watchlist-sync'].schedule,
      job: schedule.scheduleJob(jobs['plex-watchlist-sync'].schedule, () => {
        logger.info('Starting scheduled job: Plex Watchlist Sync', {
          label: 'Jobs',
        });
        watchlistSync.syncWatchlist().catch((e) => {
          logger.error('Failed to sync watchlists', {
            label: 'Plex Watchlist Sync',
            errorMessage: e.message,
          });
        });
      }),
    });
  } else if (
    mediaServerType === MediaServerType.JELLYFIN ||
    mediaServerType === MediaServerType.EMBY
  ) {
    // Run recently added jellyfin sync every 5 minutes
    scheduledJobs.push({
      id: 'jellyfin-recently-added-scan',
      name: 'Jellyfin Recently Added Scan',
      type: 'process',
      interval: 'minutes',
      cronSchedule: jobs['jellyfin-recently-added-scan'].schedule,
      job: schedule.scheduleJob(
        jobs['jellyfin-recently-added-scan'].schedule,
        () => {
          logger.info('Starting scheduled job: Jellyfin Recently Added Scan', {
            label: 'Jobs',
          });
          jellyfinRecentScanner.run();
        }
      ),
      running: () => jellyfinRecentScanner.status().running,
      cancelFn: () => jellyfinRecentScanner.cancel(),
    });

    // Run full jellyfin sync every 24 hours
    scheduledJobs.push({
      id: 'jellyfin-full-scan',
      name: 'Jellyfin Full Library Scan',
      type: 'process',
      interval: 'hours',
      cronSchedule: jobs['jellyfin-full-scan'].schedule,
      job: schedule.scheduleJob(jobs['jellyfin-full-scan'].schedule, () => {
        logger.info('Starting scheduled job: Jellyfin Full Scan', {
          label: 'Jobs',
        });
        jellyfinFullScanner.run();
      }),
      running: () => jellyfinFullScanner.status().running,
      cancelFn: () => jellyfinFullScanner.cancel(),
    });

    if (getSettings().books.enabled) {
      scheduledJobs.push({
        id: 'jellyfin-audiobooks-recently-added',
        name: 'Jellyfin Audiobooks Recently Added Scan',
        type: 'process',
        interval: 'minutes',
        cronSchedule: jobs['jellyfin-audiobooks-recently-added'].schedule,
        job: schedule.scheduleJob(
          jobs['jellyfin-audiobooks-recently-added'].schedule,
          () => {
            logger.info(
              'Starting scheduled job: Jellyfin Audiobooks Recently Added Scan',
              {
                label: 'Jobs',
              }
            );
            jellyfinAudiobooksRecentScanner.run();
          }
        ),
        running: () => jellyfinAudiobooksRecentScanner.status().running,
        cancelFn: () => jellyfinAudiobooksRecentScanner.cancel(),
      });

      scheduledJobs.push({
        id: 'jellyfin-audiobooks-full-scan',
        name: 'Jellyfin Audiobooks Full Library Scan',
        type: 'process',
        interval: 'hours',
        cronSchedule: jobs['jellyfin-audiobooks-full-scan'].schedule,
        job: schedule.scheduleJob(
          jobs['jellyfin-audiobooks-full-scan'].schedule,
          () => {
            logger.info(
              'Starting scheduled job: Jellyfin Audiobooks Full Library Scan',
              {
                label: 'Jobs',
              }
            );
            jellyfinAudiobooksFullScanner.run();
          }
        ),
        running: () => jellyfinAudiobooksFullScanner.status().running,
        cancelFn: () => jellyfinAudiobooksFullScanner.cancel(),
      });
    }
  }

  // Run full radarr scan every 24 hours
  scheduledJobs.push({
    id: 'radarr-scan',
    name: 'Radarr Scan',
    type: 'process',
    interval: 'hours',
    cronSchedule: jobs['radarr-scan'].schedule,
    job: schedule.scheduleJob(jobs['radarr-scan'].schedule, () => {
      logger.info('Starting scheduled job: Radarr Scan', { label: 'Jobs' });
      radarrScanner.run();
    }),
    running: () => radarrScanner.status().running,
    cancelFn: () => radarrScanner.cancel(),
  });

  // Run full sonarr scan every 24 hours
  scheduledJobs.push({
    id: 'sonarr-scan',
    name: 'Sonarr Scan',
    type: 'process',
    interval: 'hours',
    cronSchedule: jobs['sonarr-scan'].schedule,
    job: schedule.scheduleJob(jobs['sonarr-scan'].schedule, () => {
      logger.info('Starting scheduled job: Sonarr Scan', { label: 'Jobs' });
      sonarrScanner.run();
    }),
    running: () => sonarrScanner.status().running,
    cancelFn: () => sonarrScanner.cancel(),
  });

  // Checks if media is still available in plex/sonarr/radarr libs
  scheduledJobs.push({
    id: 'availability-sync',
    name: 'Media Availability Sync',
    type: 'process',
    interval: 'hours',
    cronSchedule: jobs['availability-sync'].schedule,
    job: schedule.scheduleJob(jobs['availability-sync'].schedule, () => {
      logger.info('Starting scheduled job: Media Availability Sync', {
        label: 'Jobs',
      });
      availabilitySync.run();
    }),
    running: () => availabilitySync.running,
    cancelFn: () => availabilitySync.cancel(),
  });

  // Run download sync every minute
  scheduledJobs.push({
    id: 'download-sync',
    name: 'Download Sync',
    type: 'command',
    interval: 'seconds',
    cronSchedule: jobs['download-sync'].schedule,
    job: schedule.scheduleJob(jobs['download-sync'].schedule, () => {
      logger.debug('Starting scheduled job: Download Sync', {
        label: 'Jobs',
      });
      downloadTracker.updateDownloads();
    }),
  });

  // Reset download sync everyday at 01:00 am
  scheduledJobs.push({
    id: 'download-sync-reset',
    name: 'Download Sync Reset',
    type: 'command',
    interval: 'hours',
    cronSchedule: jobs['download-sync-reset'].schedule,
    job: schedule.scheduleJob(jobs['download-sync-reset'].schedule, () => {
      logger.info('Starting scheduled job: Download Sync Reset', {
        label: 'Jobs',
      });
      downloadTracker.resetDownloadTracker();
    }),
  });

  // Run image cache cleanup every 24 hours
  scheduledJobs.push({
    id: 'image-cache-cleanup',
    name: 'Image Cache Cleanup',
    type: 'process',
    interval: 'hours',
    cronSchedule: jobs['image-cache-cleanup'].schedule,
    job: schedule.scheduleJob(jobs['image-cache-cleanup'].schedule, () => {
      logger.info('Starting scheduled job: Image Cache Cleanup', {
        label: 'Jobs',
      });
      // Clean TMDB image cache
      ImageProxy.clearCache('tmdb');
      ImageProxy.clearCache('tvdb');
      ImageProxy.clearCache('hardcover');
      SERIAL_IMAGE_CACHE_KEYS.forEach((key) => ImageProxy.clearCache(key));

      // Clean users avatar image cache
      ImageProxy.clearCache('avatar');
    }),
  });

  scheduledJobs.push({
    id: 'process-blocklisted-tags',
    name: 'Process Blocklisted Tags',
    type: 'process',
    interval: 'days',
    cronSchedule: jobs['process-blocklisted-tags'].schedule,
    job: schedule.scheduleJob(jobs['process-blocklisted-tags'].schedule, () => {
      logger.info('Starting scheduled job: Process Blocklisted Tags', {
        label: 'Jobs',
      });
      blocklistedTagsProcessor.run();
    }),
    running: () => blocklistedTagsProcessor.status().running,
    cancelFn: () => blocklistedTagsProcessor.cancel(),
  });

  logger.info('Scheduled jobs loaded', { label: 'Jobs' });
};
