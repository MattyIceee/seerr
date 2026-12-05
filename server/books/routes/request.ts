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
  BookRequestNotFoundError,
  BookRequestStateError,
  BookRequestValidationError,
  BooksDisabledError,
  editBookRequest,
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

const toHttpError = (error: unknown): { status: number; message: string } => {
  if (error instanceof BooksDisabledError) {
    return { status: 404, message: error.message };
  }

  if (error instanceof BookNotFoundError) {
    return { status: 404, message: error.message };
  }

  if (error instanceof BookRequestNotFoundError) {
    return { status: 404, message: error.message };
  }

  if (error instanceof BookRequestValidationError) {
    return { status: 400, message: error.message };
  }

  if (error instanceof BookRequestStateError) {
    return { status: 409, message: error.message };
  }

  if (
    error instanceof RequestPermissionError ||
    error instanceof QuotaRestrictedError
  ) {
    return { status: 403, message: error.message };
  }

  if (error instanceof ScriptoriumError) {
    return { status: 503, message: 'Scriptorium is unavailable.' };
  }

  return {
    status: 500,
    message: error instanceof Error ? error.message : 'Request failed.',
  };
};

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
        return next(toHttpError(error));
      }
    }
  );

  bookRequestRoutes.put<
    { requestId: string },
    BookMediaRequest,
    BookRequestBody
  >('/request/:requestId', async (req, res, next) => {
    try {
      const edited = await editBookRequest(
        Number(req.params.requestId),
        req.body,
        req.user as NonNullable<typeof req.user>,
        clientFactory
      );

      return res.status(200).json(edited);
    } catch (error) {
      return next(toHttpError(error));
    }
  });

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
