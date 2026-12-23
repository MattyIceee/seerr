import TautulliAPI from '@server/api/tautulli';
import { MediaType } from '@server/constants/media';
import { getRepository } from '@server/datasource';
import Media from '@server/entity/Media';
import { User } from '@server/entity/User';
import type { MediaWatchDataResponse } from '@server/interfaces/api/mediaInterfaces';
import { Permission } from '@server/lib/permissions';
import { getSettings } from '@server/lib/settings';
import logger from '@server/logger';
import { isAuthenticated } from '@server/middleware/auth';
import { Router } from 'express';
import { In } from 'typeorm';

const bookWatchDataRoutes = Router();

/** Audiobook plays from Tautulli, summed over every edition Plex has. */
bookWatchDataRoutes.get<{ hardcoverId: string }, MediaWatchDataResponse>(
  '/:hardcoverId/watch_data',
  isAuthenticated(Permission.ADMIN),
  async (req, res, next) => {
    const settings = getSettings().tautulli;

    if (!settings.hostname || !settings.port || !settings.apiKey) {
      return next({ status: 404, message: 'Tautulli API not configured.' });
    }

    try {
      const media = await getRepository(Media).findOne({
        where: {
          hardcoverId: Number(req.params.hardcoverId),
          mediaType: MediaType.BOOK,
        },
        relations: { editions: true },
      });

      if (!media) {
        return next({ status: 404, message: 'Media does not exist.' });
      }

      const ratingKeys = [
        ...new Set(
          media.editions.flatMap((edition) =>
            edition.format === 'audiobook' && edition.ratingKey
              ? [edition.ratingKey]
              : []
          )
        ),
      ];

      if (ratingKeys.length === 0) {
        return res.status(200).json({});
      }

      const tautulli = new TautulliAPI(settings);
      const plays = new Map<number, number>();
      const plexIds = new Set<number>();

      for (const ratingKey of ratingKeys) {
        for (const stats of await tautulli.getMediaWatchStats(ratingKey)) {
          plays.set(
            stats.query_days,
            (plays.get(stats.query_days) ?? 0) + stats.total_plays
          );
        }
        for (const user of await tautulli.getMediaWatchUsers(ratingKey)) {
          plexIds.add(user.user_id);
        }
      }

      const users = plexIds.size
        ? await getRepository(User).find({
            where: { plexId: In([...plexIds]) },
          })
        : [];

      return res.status(200).json({
        data: {
          users: users.map((user) => user.filter() as User),
          playCount: plays.get(0) ?? 0,
          playCount7Days: plays.get(7) ?? 0,
          playCount30Days: plays.get(30) ?? 0,
        },
      });
    } catch (e) {
      logger.error('Something went wrong fetching book watch data', {
        label: 'API',
        errorMessage: e.message,
        hardcoverId: req.params.hardcoverId,
      });
      return next({ status: 500, message: 'Failed to fetch watch data.' });
    }
  }
);

export default bookWatchDataRoutes;
