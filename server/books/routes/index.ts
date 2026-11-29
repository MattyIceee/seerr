import { booksEnabled } from '@server/books/lib/switch';
import { Router } from 'express';
import bookDetailsRoutes from './details';
import bookPermissionRoutes from './permissions';

export const createBookRoutes = (detailsRouter = bookDetailsRoutes) => {
  const bookRoutes = Router();

  bookRoutes.use((_req, res, next) => {
    if (!booksEnabled()) {
      return res.status(404).json({ message: 'Books are disabled' });
    }

    next();
  });

  bookRoutes.use('/permissions', bookPermissionRoutes);

  bookRoutes.get('/status', (_req, res) => {
    res.status(200).json({ enabled: true });
  });

  bookRoutes.use(detailsRouter);

  return bookRoutes;
};

export default createBookRoutes();
