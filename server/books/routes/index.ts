import { booksEnabled } from '@server/books/lib/switch';
import { Router } from 'express';

const bookRoutes = Router();

bookRoutes.use((_req, res, next) => {
  if (!booksEnabled()) {
    return res.status(404).json({ message: 'Books are disabled' });
  }

  next();
});

bookRoutes.get('/status', (_req, res) => {
  res.status(200).json({ enabled: true });
});

export default bookRoutes;
