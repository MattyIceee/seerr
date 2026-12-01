import ScriptoriumAPI, {
  type ScriptoriumBook,
} from '@server/books/api/scriptorium';
import dataSource from '@server/datasource';
import type Media from '@server/entity/Media';
import EditionRequest from '@server/entity/books/EditionRequest';
import { getSettings } from '@server/lib/settings';
import logger from '@server/logger';

export interface BookNotificationInfo {
  subject: string;
  message: string;
  image?: string;
  extra: { name: string; value: string }[];
}

export type BookNotificationClient = { getBook: ScriptoriumAPI['getBook'] };

const formatLabel: Record<string, string> = {
  audiobook: 'Audiobook',
  ebook: 'Ebook',
};

/**
 * Title, author and cover for a book notification. scriptorium is queried once;
 * when it fails the notification is still sent, without a cover or author.
 */
export const getBookNotificationInfo = async (
  media: Pick<Media, 'id' | 'hardcoverId'>,
  requestId?: number,
  client: BookNotificationClient = new ScriptoriumAPI(
    getSettings().books.scriptorium
  )
): Promise<BookNotificationInfo> => {
  let book: ScriptoriumBook | null = null;

  try {
    if (media.hardcoverId != null) {
      book = await client.getBook(media.hardcoverId);
    }
  } catch (e) {
    logger.warn('Unable to fetch book details for a notification', {
      label: 'Notifications',
      hardcoverId: media.hardcoverId,
      errorMessage: e.message,
    });
  }

  const extra: BookNotificationInfo['extra'] = [];

  if (requestId != null) {
    const editionRequests = await dataSource.manager.find(EditionRequest, {
      where: { request: { id: requestId } },
      order: { id: 'ASC' },
    });
    const formats = [...new Set(editionRequests.map((e) => e.format))];

    if (formats.length > 0) {
      extra.push({
        name: 'Requested Formats',
        value: formats
          .map((format) => formatLabel[format] ?? format)
          .join(', '),
      });
    }
  }

  return {
    subject: book?.title ?? 'Unknown Book',
    message: book?.authors?.length
      ? `by ${book.authors.map((author) => author.name).join(', ')}`
      : '',
    image: book?.coverUrl ?? undefined,
    extra,
  };
};
