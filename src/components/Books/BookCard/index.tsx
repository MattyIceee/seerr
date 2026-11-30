import type { BookCardItem } from '@app/components/Books/bookList';
import CachedImage from '@app/components/Common/CachedImage';
import StatusBadgeMini from '@app/components/Common/StatusBadgeMini';
import Tooltip from '@app/components/Common/Tooltip';
import defineMessages from '@app/utils/defineMessages';
import { withProperties } from '@app/utils/typeHelpers';
import { BookOpenIcon, SpeakerWaveIcon } from '@heroicons/react/24/outline';
import { MediaStatus } from '@server/constants/media';
import Link from 'next/link';
import { useIntl } from 'react-intl';

import Placeholder from './Placeholder';

interface BookCardProps {
  book: BookCardItem;
  canExpand?: boolean;
}

const messages = defineMessages('components.Books.BookCard', {
  book: 'Book',
  audiobookAvailable: 'Audiobook available',
  ebookAvailable: 'Ebook available',
});

const BookCard = ({ book, canExpand = false }: BookCardProps) => {
  const intl = useIntl();
  const status = book.mediaInfo?.status;
  const authors = book.authors.map((author) => author.name).join(', ');

  return (
    <div
      className={canExpand ? 'w-full' : 'w-36 sm:w-36 md:w-44'}
      data-testid="book-card"
    >
      <Link href={`/book/${book.id}`} className="group block">
        <div
          className="relative transform-gpu overflow-hidden rounded-xl bg-gray-800 shadow ring-1 ring-gray-700 transition duration-300 group-hover:scale-105 group-hover:shadow-lg group-hover:ring-gray-500"
          style={{ paddingBottom: '150%' }}
        >
          <CachedImage
            type="hardcover"
            className="absolute inset-0 h-full w-full"
            src={book.coverUrl || '/images/seerr_poster_not_found_logo_top.png'}
            alt={book.title}
            fill
            sizes="(max-width: 640px) 9rem, 11rem"
            style={{ objectFit: 'cover' }}
          />
          <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between p-2">
            <div className="rounded-full border border-blue-500 bg-blue-600/80 px-2 py-1 text-xs font-medium uppercase tracking-wider text-white shadow-md">
              {intl.formatMessage(messages.book)}
            </div>
            {status && status !== MediaStatus.UNKNOWN && (
              <StatusBadgeMini status={status} shrink />
            )}
          </div>
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-gray-900 to-transparent" />
        </div>
        <div className="mt-2">
          {book.releaseYear != null && (
            <div className="text-sm font-medium text-gray-200">
              {book.releaseYear}
            </div>
          )}
          <h2
            className="truncate font-semibold text-white"
            title={book.title}
            data-testid="book-card-title"
          >
            {book.title}
          </h2>
          <div className="truncate text-xs text-gray-400" title={authors}>
            {authors}
          </div>
          {(book.hasAudiobook || book.hasEbook) && (
            <div className="mt-1 flex items-center gap-2">
              {book.hasAudiobook && (
                <Tooltip
                  content={intl.formatMessage(messages.audiobookAvailable)}
                >
                  <span
                    role="img"
                    aria-label={intl.formatMessage(messages.audiobookAvailable)}
                    className="text-gray-400"
                  >
                    <SpeakerWaveIcon className="h-4 w-4" />
                  </span>
                </Tooltip>
              )}
              {book.hasEbook && (
                <Tooltip content={intl.formatMessage(messages.ebookAvailable)}>
                  <span
                    role="img"
                    aria-label={intl.formatMessage(messages.ebookAvailable)}
                    className="text-gray-400"
                  >
                    <BookOpenIcon className="h-4 w-4" />
                  </span>
                </Tooltip>
              )}
            </div>
          )}
        </div>
      </Link>
    </div>
  );
};

export default withProperties(BookCard, { Placeholder });
