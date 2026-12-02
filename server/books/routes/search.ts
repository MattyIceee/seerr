import { searchBooks } from '@server/books/lib/search';
import logger from '@server/logger';
import { Router } from 'express';
import { z } from 'zod';

const BookSearchQuerySchema = z.object({
  query: z.string().trim().min(1),
  page: z.coerce.number().int().min(1).default(1),
  kind: z.enum(['book', 'related']).default('book'),
});

export const createBookSearchRoutes = (search = searchBooks): Router => {
  const bookSearchRoutes = Router();

  bookSearchRoutes.get('/', async (req, res, next) => {
    const parsed = BookSearchQuerySchema.safeParse(req.query);

    if (!parsed.success) {
      return res.status(400).json({ message: 'Invalid search query.' });
    }

    try {
      return res
        .status(200)
        .json(
          await search(
            parsed.data.query,
            parsed.data.page,
            req.user,
            parsed.data.kind
          )
        );
    } catch (error) {
      logger.debug('Something went wrong retrieving book search results', {
        label: 'API',
        errorMessage: error.message,
        query: parsed.data.query,
      });
      return next({
        status: 500,
        message: 'Unable to retrieve book search results.',
      });
    }
  });

  return bookSearchRoutes;
};

export default createBookSearchRoutes();
