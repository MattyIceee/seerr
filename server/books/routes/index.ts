import { booksEnabled } from '@server/books/lib/switch';
import { Router } from 'express';
import bookDetailsRoutes from './details';
import bookDiscoverRoutes from './discover';
import bookListRoutes from './lists';
import bookPermissionRoutes from './permissions';
import bookRequestRoutes from './request';
import bookSearchRoutes from './search';
import bookWatchDataRoutes from './watchData';

export const createBookRoutes = (
  detailsRouter = bookDetailsRoutes,
  requestRouter = bookRequestRoutes
) => {
  const bookRoutes = Router();

  bookRoutes.use((_req, res, next) => {
    if (!booksEnabled()) {
      return res.status(404).json({ message: 'Books are disabled' });
    }

    next();
  });

  bookRoutes.use('/permissions', bookPermissionRoutes);
  // Before the details router, whose `/:hardcoverId` would otherwise match `/lists`.
  bookRoutes.use('/lists', bookListRoutes);
  bookRoutes.use('/discover', bookDiscoverRoutes);
  bookRoutes.use('/search', bookSearchRoutes);

  bookRoutes.get('/status', (_req, res) => {
    res.status(200).json({ enabled: true });
  });

  bookRoutes.use(requestRouter);
  bookRoutes.use(bookWatchDataRoutes);
  bookRoutes.use(detailsRouter);

  return bookRoutes;
};

export default createBookRoutes();
