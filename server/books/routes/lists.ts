import ScriptoriumAPI, {
  type ScriptoriumBookSummary,
  type ScriptoriumListEntry,
  type ScriptoriumPagedResponse,
} from '@server/books/api/scriptorium';
import { MediaRequestStatus, MediaType } from '@server/constants/media';
import { getRepository } from '@server/datasource';
import Media from '@server/entity/Media';
import type { User } from '@server/entity/User';
import { getSettings } from '@server/lib/settings';
import logger from '@server/logger';
import { Router } from 'express';
import { z } from 'zod';

interface BookListResult extends ScriptoriumBookSummary {
  mediaType: 'book';
  mediaInfo?: Media;
}

type ScriptoriumListsClient = Pick<ScriptoriumAPI, 'getLists' | 'getList'>;

const BookListPageSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
});

const getBookMedia = async (
  user: User | undefined,
  books: ScriptoriumBookSummary[]
): Promise<Map<number, Media>> => {
  const bookIds = [...new Set(books.map((book) => book.id))];

  if (bookIds.length === 0) {
    return new Map();
  }

  const mediaRepository = getRepository(Media);
  const media = await mediaRepository
    .createQueryBuilder('media')
    .leftJoinAndSelect(
      'media.watchlists',
      'watchlist',
      'watchlist.requestedBy = :userId',
      { userId: user?.id }
    )
    .where('media.hardcoverId IN (:...bookIds)', { bookIds })
    .andWhere('media.mediaType = :mediaType', { mediaType: MediaType.BOOK })
    .getMany();

  if (getSettings().main.hideRequested && media.length > 0) {
    const activeRequestMediaIds = await mediaRepository
      .createQueryBuilder('media')
      .select('media.id', 'id')
      .distinct(true)
      .innerJoin('media.requests', 'request')
      .where('media.id IN (:...mediaIds)', {
        mediaIds: media.map((item) => item.id),
      })
      .andWhere('request.status IN (:...statuses)', {
        statuses: [MediaRequestStatus.PENDING, MediaRequestStatus.APPROVED],
      })
      .getRawMany<{ id: number }>();

    const activeIds = new Set(activeRequestMediaIds.map((row) => row.id));
    media.forEach((item) => {
      item.hasActiveRequest = activeIds.has(item.id);
    });
  }

  return new Map(media.map((item) => [item.hardcoverId as number, item]));
};

const mapBookList = (
  data: ScriptoriumPagedResponse<ScriptoriumListEntry>,
  media: Map<number, Media>
): ScriptoriumPagedResponse<BookListResult> => ({
  ...data,
  results: data.results.flatMap((entry) =>
    entry.book
      ? [
          {
            ...entry.book,
            mediaType: 'book' as const,
            mediaInfo: media.get(entry.book.id),
          },
        ]
      : []
  ),
});

export const createBookListRoutes = (
  createClient: () => ScriptoriumListsClient = () =>
    new ScriptoriumAPI(getSettings().books.scriptorium)
): Router => {
  const bookListRoutes = Router();

  bookListRoutes.get('/', async (_req, res, next) => {
    try {
      return res.status(200).json(await createClient().getLists());
    } catch (error) {
      logger.debug('Something went wrong retrieving book lists', {
        label: 'API',
        errorMessage: error.message,
      });
      return next({
        status: 500,
        message: 'Unable to retrieve book lists.',
      });
    }
  });

  bookListRoutes.get<{ slug: string }>('/:slug', async (req, res, next) => {
    const parsedPage = BookListPageSchema.safeParse(req.query);

    if (!parsedPage.success) {
      return res.status(400).json({ message: 'Invalid page number.' });
    }

    try {
      const client = createClient();
      const data = await client.getList(req.params.slug, parsedPage.data.page);

      if (!data) {
        return next({ status: 404, message: 'Book list not found.' });
      }

      const books = data.results.flatMap((entry) =>
        entry.book ? [entry.book] : []
      );
      const media = await getBookMedia(req.user, books);

      return res.status(200).json(mapBookList(data, media));
    } catch (error) {
      logger.debug('Something went wrong retrieving a book list', {
        label: 'API',
        errorMessage: error.message,
        slug: req.params.slug,
      });
      return next({
        status: 500,
        message: 'Unable to retrieve the book list.',
      });
    }
  });

  return bookListRoutes;
};

export default createBookListRoutes();
