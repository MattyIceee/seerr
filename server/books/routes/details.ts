import ScriptoriumAPI, {
  ScriptoriumError,
} from '@server/books/api/scriptorium';
import type {
  BookAudioChoice,
  BookAuthorBooksResponse,
  BookAuthorDetails,
  BookDetails,
} from '@server/books/interfaces/book';
import {
  mapAudioChoices,
  mapBookDetails,
  mapBookSeries,
  mapBookSummary,
} from '@server/books/lib/bookResponses';
import { getRelatedBookMedia } from '@server/books/lib/relatedMedia';
import { getSettings } from '@server/lib/settings';
import logger from '@server/logger';
import type { NextFunction } from 'express';
import { Router } from 'express';

const createClient = () => new ScriptoriumAPI(getSettings().books.scriptorium);

export type BookScriptoriumClient = Pick<
  ScriptoriumAPI,
  | 'getBook'
  | 'getAuthor'
  | 'getAuthorBooks'
  | 'getSeries'
  | 'getSimilar'
  | 'getBookAudiobooks'
>;

export const createBookDetailsRoutes = (
  clientFactory: () => BookScriptoriumClient = createClient
) => {
  const bookDetailsRoutes = Router();

  const getPage = (value: unknown): number => {
    const page = Number.parseInt(String(value ?? '1'), 10);
    return Number.isInteger(page) && page > 0 ? page : 1;
  };

  const handleError = (
    error: unknown,
    next: NextFunction,
    resource: string,
    id: string
  ) => {
    if (error instanceof ScriptoriumError && error.status === 404) {
      return next({ status: 404, message: `${resource} not found.` });
    }

    logger.debug(`Something went wrong retrieving ${resource.toLowerCase()}`, {
      label: 'API',
      errorMessage: error instanceof Error ? error.message : 'Unknown error',
      [`${resource.toLowerCase()}Id`]: id,
    });

    return next({ status: 503, message: 'Scriptorium is unavailable.' });
  };

  bookDetailsRoutes.get<{ hardcoverId: string }, BookDetails>(
    '/:hardcoverId',
    async (req, res, next) => {
      try {
        const book = await clientFactory().getBook(
          Number(req.params.hardcoverId)
        );

        if (!book) {
          return next({ status: 404, message: 'Book not found.' });
        }

        const media = await getRelatedBookMedia(req.user, [book.id]);
        return res.status(200).json(mapBookDetails(book, media[0]));
      } catch (error) {
        return handleError(error, next, 'Book', req.params.hardcoverId);
      }
    }
  );

  // Separate from the book itself: Audible lookups are slow and only requesting needs them.
  bookDetailsRoutes.get<{ hardcoverId: string }, BookAudioChoice[]>(
    '/:hardcoverId/audiobooks',
    async (req, res, next) => {
      try {
        const client = clientFactory();
        const hardcoverId = Number(req.params.hardcoverId);
        const [book, candidates] = await Promise.all([
          client.getBook(hardcoverId),
          client.getBookAudiobooks(hardcoverId),
        ]);

        if (!book) {
          return next({ status: 404, message: 'Book not found.' });
        }

        const media = await getRelatedBookMedia(req.user, [book.id]);
        return res
          .status(200)
          .json(mapAudioChoices(book, candidates, media[0]));
      } catch (error) {
        return handleError(error, next, 'Book', req.params.hardcoverId);
      }
    }
  );

  bookDetailsRoutes.get<{ hardcoverId: string }, BookAuthorBooksResponse>(
    '/:hardcoverId/similar',
    async (req, res, next) => {
      try {
        const result = await clientFactory().getSimilar(
          Number(req.params.hardcoverId),
          getPage(req.query.page)
        );
        const media = await getRelatedBookMedia(
          req.user,
          result.results.map((book) => book.id)
        );

        return res.status(200).json({
          ...result,
          results: result.results.map((book) =>
            mapBookSummary(
              book,
              media.find((item) => item.hardcoverId === book.id)
            )
          ),
        });
      } catch (error) {
        return handleError(error, next, 'Book', req.params.hardcoverId);
      }
    }
  );

  bookDetailsRoutes.get<{ id: string }, BookAuthorDetails>(
    '/author/:id',
    async (req, res, next) => {
      try {
        const author = await clientFactory().getAuthor(Number(req.params.id));

        if (!author) {
          return next({ status: 404, message: 'Author not found.' });
        }

        return res.status(200).json(author);
      } catch (error) {
        return handleError(error, next, 'Author', req.params.id);
      }
    }
  );

  bookDetailsRoutes.get<{ id: string }, BookAuthorBooksResponse>(
    '/author/:id/books',
    async (req, res, next) => {
      try {
        const result = await clientFactory().getAuthorBooks(
          Number(req.params.id),
          getPage(req.query.page)
        );
        const media = await getRelatedBookMedia(
          req.user,
          result.results.map((book) => book.id)
        );

        return res.status(200).json({
          ...result,
          results: result.results.map((book) =>
            mapBookSummary(
              book,
              media.find((item) => item.hardcoverId === book.id)
            )
          ),
        });
      } catch (error) {
        return handleError(error, next, 'Author', req.params.id);
      }
    }
  );

  bookDetailsRoutes.get('/series/:id', async (req, res, next) => {
    try {
      const series = await clientFactory().getSeries(Number(req.params.id));

      if (!series) {
        return next({ status: 404, message: 'Series not found.' });
      }

      const media = await getRelatedBookMedia(
        req.user,
        series.books.map((book) => book.id)
      );
      return res.status(200).json(mapBookSeries(series, media));
    } catch (error) {
      return handleError(error, next, 'Series', req.params.id);
    }
  });

  return bookDetailsRoutes;
};

export default createBookDetailsRoutes();
