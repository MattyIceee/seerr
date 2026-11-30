import ScriptoriumAPI, {
  ScriptoriumError,
} from '@server/books/api/scriptorium';
import type {
  BookMediaRequest,
  BookQuotaResponse,
  BookRequestBody,
} from '@server/books/interfaces/book';
import {
  BookNotFoundError,
  BookRequestValidationError,
  BooksDisabledError,
  getBookQuota,
  requestBook,
  type BookRequestClient,
} from '@server/books/lib/bookRequest';
import {
  QuotaRestrictedError,
  RequestPermissionError,
} from '@server/entity/MediaRequest';
import { getSettings } from '@server/lib/settings';
import { isAuthenticated } from '@server/middleware/auth';
import { Router } from 'express';

const createClient = (): BookRequestClient =>
  new ScriptoriumAPI(getSettings().books.scriptorium);

export const createBookRequestRoutes = (
  clientFactory: () => BookRequestClient = createClient
) => {
  const bookRequestRoutes = Router();

  bookRequestRoutes.use(isAuthenticated());

  bookRequestRoutes.post<never, BookMediaRequest, BookRequestBody>(
    '/request',
    async (req, res, next) => {
      try {
        const requestedBook = await requestBook(
          req.body,
          req.user as NonNullable<typeof req.user>,
          clientFactory
        );

        return res.status(201).json(requestedBook);
      } catch (error) {
        if (error instanceof BooksDisabledError) {
          return next({ status: 404, message: error.message });
        }

        if (
          error instanceof BookRequestValidationError ||
          error instanceof BookNotFoundError
        ) {
          return next({
            status: error instanceof BookNotFoundError ? 404 : 400,
            message: error.message,
          });
        }

        if (
          error instanceof RequestPermissionError ||
          error instanceof QuotaRestrictedError
        ) {
          return next({ status: 403, message: error.message });
        }

        if (error instanceof ScriptoriumError) {
          return next({
            status: 503,
            message: 'Scriptorium is unavailable.',
          });
        }

        return next({
          status: 500,
          message: error instanceof Error ? error.message : 'Request failed.',
        });
      }
    }
  );

  bookRequestRoutes.get<never, BookQuotaResponse>(
    '/quota',
    async (req, res, next) => {
      try {
        return res
          .status(200)
          .json(await getBookQuota(req.user as NonNullable<typeof req.user>));
      } catch (error) {
        return next({
          status: 500,
          message:
            error instanceof Error
              ? error.message
              : 'Unable to retrieve quota.',
        });
      }
    }
  );

  return bookRequestRoutes;
};

export default createBookRequestRoutes();
