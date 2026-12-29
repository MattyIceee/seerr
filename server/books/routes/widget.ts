import { getWidgetRequests } from '@server/books/lib/widgetRequests';
import { MediaType } from '@server/constants/media';
import logger from '@server/logger';
import { Router } from 'express';
import { z } from 'zod';

const WidgetRequestsQuerySchema = z.object({
  take: z.coerce.number().int().min(1).max(50).default(20),
  mediaType: z
    .union([z.literal('all'), z.nativeEnum(MediaType)])
    .default('all'),
});

/** For dashboards such as Homarr. Unlike `/request` it always includes books. */
export const createWidgetRoutes = (list = getWidgetRequests): Router => {
  const widgetRoutes = Router();

  widgetRoutes.get('/requests', async (req, res, next) => {
    const parsed = WidgetRequestsQuerySchema.safeParse(req.query);

    if (!parsed.success) {
      return next({ status: 400, message: 'Invalid widget query.' });
    }

    if (!req.user) {
      return next({ status: 403, message: 'You must be logged in.' });
    }

    try {
      return res
        .status(200)
        .json({ results: await list(req.user, parsed.data) });
    } catch (error) {
      logger.error('Something went wrong retrieving widget requests', {
        label: 'API',
        errorMessage: error instanceof Error ? error.message : 'Unknown error',
      });
      return next({ status: 500, message: 'Unable to retrieve requests.' });
    }
  });

  return widgetRoutes;
};

export default createWidgetRoutes();
