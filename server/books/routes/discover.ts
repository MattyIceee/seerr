import ScriptoriumAPI, {
  ScriptoriumError,
  type ScriptoriumBookSummary,
  type ScriptoriumDiscoverParams,
  type ScriptoriumDiscoverVocabulary,
} from '@server/books/api/scriptorium';
import type Media from '@server/entity/Media';
import { getSettings } from '@server/lib/settings';
import logger from '@server/logger';
import { Router } from 'express';
import { z } from 'zod';
import { getBookMedia } from './lists';

interface BookDiscoverResult extends ScriptoriumBookSummary {
  mediaType: 'book';
  mediaInfo?: Media;
}

type ScriptoriumDiscoverClient = Pick<
  ScriptoriumAPI,
  'discover' | 'getDiscoverVocabulary'
>;

const VOCABULARY_TTL_MS = 60 * 60 * 1000;

const keyList = z
  .string()
  .regex(/^[a-z0-9-]+(,[a-z0-9-]+)*$/)
  .transform((value) => value.split(','));
const integer = (min: number, max: number) =>
  z.coerce.number().int().min(min).max(max);
const flag = z.enum(['true', 'false']).transform((value) => value === 'true');

/** Only the filters scriptorium supports; anything else is rejected. */
const DiscoverQuerySchema = z
  .object({
    genres: keyList.optional(),
    moods: keyList.optional(),
    format: z.enum(['audiobook', 'ebook']).optional(),
    yearFrom: integer(1000, 2100).optional(),
    yearTo: integer(1000, 2100).optional(),
    ratingMin: z.coerce.number().min(0).max(5).multipleOf(0.5).optional(),
    ratingsMin: integer(0, 10_000_000).optional(),
    pagesMin: integer(0, 100_000).optional(),
    pagesMax: integer(0, 100_000).optional(),
    audioHoursMin: integer(0, 1000).optional(),
    audioHoursMax: integer(0, 1000).optional(),
    includeComics: flag.optional(),
    includeCompilations: flag.optional(),
    sort: z.enum(['popular', 'rating', 'newest', 'read']).optional(),
    page: integer(1, 400).default(1),
  })
  .strict();

export const createBookDiscoverRoutes = (
  createClient: () => ScriptoriumDiscoverClient = () =>
    new ScriptoriumAPI(getSettings().books.scriptorium)
): Router => {
  const bookDiscoverRoutes = Router();
  let vocabulary:
    | { value: ScriptoriumDiscoverVocabulary; expiresAt: number }
    | undefined;

  bookDiscoverRoutes.get('/vocabulary', async (_req, res, next) => {
    try {
      if (!vocabulary || vocabulary.expiresAt <= Date.now()) {
        vocabulary = {
          value: await createClient().getDiscoverVocabulary(),
          expiresAt: Date.now() + VOCABULARY_TTL_MS,
        };
      }
      return res.status(200).json(vocabulary.value);
    } catch (error) {
      logger.debug('Something went wrong retrieving the book filters', {
        label: 'API',
        errorMessage: error.message,
      });
      return next({
        status: 500,
        message: 'Unable to retrieve book filters.',
      });
    }
  });

  bookDiscoverRoutes.get('/', async (req, res, next) => {
    const parsed = DiscoverQuerySchema.safeParse(req.query);

    if (!parsed.success) {
      return res.status(400).json({ message: 'Invalid book filters.' });
    }

    const params: ScriptoriumDiscoverParams = parsed.data;

    try {
      const data = await createClient().discover(params);
      const media = await getBookMedia(req.user, data.results);
      const results: BookDiscoverResult[] = data.results.map((book) => ({
        ...book,
        mediaType: 'book',
        mediaInfo: media.get(book.id),
      }));

      return res.status(200).json({ ...data, results });
    } catch (error) {
      if (error instanceof ScriptoriumError && error.status === 400) {
        return res.status(400).json({ message: 'Invalid book filters.' });
      }
      logger.debug('Something went wrong discovering books', {
        label: 'API',
        errorMessage: error.message,
      });
      return next({
        status: 500,
        message: 'Unable to retrieve books.',
      });
    }
  });

  return bookDiscoverRoutes;
};

export default createBookDiscoverRoutes();
