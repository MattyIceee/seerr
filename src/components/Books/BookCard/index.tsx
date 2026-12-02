import BookRequestModal from '@app/components/Books/BookRequestModal';
import type { BookCardItem } from '@app/components/Books/bookList';
import Button from '@app/components/Common/Button';
import CachedImage from '@app/components/Common/CachedImage';
import StatusBadgeMini from '@app/components/Common/StatusBadgeMini';
import Tooltip from '@app/components/Common/Tooltip';
import { useIsTouch } from '@app/hooks/useIsTouch';
import { useUser } from '@app/hooks/useUser';
import globalMessages from '@app/i18n/globalMessages';
import defineMessages from '@app/utils/defineMessages';
import { withProperties } from '@app/utils/typeHelpers';
import { Transition } from '@headlessui/react';
import {
  ArrowDownTrayIcon,
  BookOpenIcon,
  SpeakerWaveIcon,
} from '@heroicons/react/24/outline';
import { canRequestFormat } from '@server/books/lib/permissionsExt';
import { MediaStatus } from '@server/constants/media';
import Link from 'next/link';
import { Fragment, useState } from 'react';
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

/**
 * Mirrors TitleCard's markup and classes: poster only at rest, with the
 * details and request button in a hover overlay.
 */
const BookCard = ({ book, canExpand = false }: BookCardProps) => {
  const intl = useIntl();
  const isTouch = useIsTouch();
  const { user } = useUser();
  const [showDetail, setShowDetail] = useState(false);
  const [showRequestModal, setShowRequestModal] = useState(false);
  const status = book.mediaInfo?.status;
  const hasStatus = !!status && status !== MediaStatus.UNKNOWN;
  const canQuickRequest =
    !!user &&
    ((book.hasAudiobook && canRequestFormat(user, 'audiobook')) ||
      (book.hasEbook && canRequestFormat(user, 'ebook'))) &&
    (status === undefined ||
      status === MediaStatus.UNKNOWN ||
      status === MediaStatus.DELETED ||
      status === MediaStatus.PARTIALLY_AVAILABLE);
  const authors = book.authors.map((author) => author.name).join(', ');
  const compact = !canQuickRequest;

  return (
    <div
      className={canExpand ? 'w-full' : 'w-36 sm:w-36 md:w-44'}
      data-testid="book-card"
    >
      <div
        className={`relative transform-gpu cursor-default overflow-hidden rounded-xl bg-gray-800 bg-cover outline-none ring-1 transition duration-300 ${
          showDetail
            ? 'scale-105 shadow-lg ring-gray-500'
            : 'scale-100 shadow ring-gray-700'
        }`}
        style={{
          paddingBottom: '150%',
        }}
        onMouseEnter={() => {
          if (!isTouch) {
            setShowDetail(true);
          }
        }}
        onMouseLeave={() => setShowDetail(false)}
        onClick={() => setShowDetail(true)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            setShowDetail(true);
          }
        }}
        role="link"
        tabIndex={0}
      >
        <div className="absolute inset-0 h-full w-full overflow-hidden">
          <CachedImage
            type="hardcover"
            className="absolute inset-0 h-full w-full"
            alt=""
            src={book.coverUrl || '/images/seerr_poster_not_found_logo_top.png'}
            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
            fill
          />
          <div className="absolute left-0 right-0 flex items-center justify-between p-2">
            <div className="pointer-events-none z-40 self-start rounded-full border border-indigo-500 bg-gradient-to-br from-indigo-500/80 to-violet-600/80 shadow-md">
              <div className="flex h-4 items-center px-2 py-2 text-center text-xs font-medium uppercase tracking-wider text-white sm:h-5">
                {intl.formatMessage(messages.book)}
              </div>
            </div>
            {hasStatus && (
              <div className="flex flex-col items-center gap-1">
                <div className="pointer-events-none z-40 flex">
                  <StatusBadgeMini status={status} shrink />
                </div>
              </div>
            )}
          </div>
          <Transition
            as={Fragment}
            show={!book.coverUrl || showDetail || showRequestModal}
            enter="transition-opacity"
            enterFrom="opacity-0"
            enterTo="opacity-100"
            leave="transition-opacity"
            leaveFrom="opacity-100"
            leaveTo="opacity-0"
          >
            <div className="absolute inset-0 overflow-hidden rounded-xl">
              <Link
                href={`/book/${book.id}`}
                className="absolute inset-0 h-full w-full cursor-pointer overflow-hidden text-left"
                style={{
                  background:
                    'linear-gradient(180deg, rgba(45, 55, 72, 0.4) 0%, rgba(45, 55, 72, 0.9) 100%)',
                }}
              >
                <div className="flex h-full w-full items-end">
                  <div
                    className={`px-2 text-white ${compact ? 'pb-2' : 'pb-11'}`}
                  >
                    {book.releaseYear != null && (
                      <div className="text-sm font-medium">
                        {book.releaseYear}
                      </div>
                    )}
                    <h1
                      className="whitespace-normal text-xl font-bold leading-tight"
                      style={{
                        WebkitLineClamp: 3,
                        display: '-webkit-box',
                        overflow: 'hidden',
                        WebkitBoxOrient: 'vertical',
                        wordBreak: 'break-word',
                      }}
                      data-testid="book-card-title"
                    >
                      {book.title}
                    </h1>
                    <div
                      className="whitespace-normal text-xs"
                      style={{
                        WebkitLineClamp: compact ? 5 : 3,
                        display: '-webkit-box',
                        overflow: 'hidden',
                        WebkitBoxOrient: 'vertical',
                        wordBreak: 'break-word',
                      }}
                    >
                      {authors}
                    </div>
                    {(book.hasAudiobook || book.hasEbook) && (
                      <div className="mt-1 flex items-center gap-2">
                        {book.hasAudiobook && (
                          <Tooltip
                            content={intl.formatMessage(
                              messages.audiobookAvailable
                            )}
                          >
                            <span
                              role="img"
                              aria-label={intl.formatMessage(
                                messages.audiobookAvailable
                              )}
                            >
                              <SpeakerWaveIcon className="h-4 w-4" />
                            </span>
                          </Tooltip>
                        )}
                        {book.hasEbook && (
                          <Tooltip
                            content={intl.formatMessage(
                              messages.ebookAvailable
                            )}
                          >
                            <span
                              role="img"
                              aria-label={intl.formatMessage(
                                messages.ebookAvailable
                              )}
                            >
                              <BookOpenIcon className="h-4 w-4" />
                            </span>
                          </Tooltip>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </Link>

              <div className="absolute bottom-0 left-0 right-0 flex justify-between px-2 py-2">
                {canQuickRequest && (
                  <Button
                    buttonType="primary"
                    buttonSize="sm"
                    onClick={(e) => {
                      e.preventDefault();
                      setShowRequestModal(true);
                    }}
                    className="h-7 w-full"
                    data-testid="book-card-request"
                  >
                    <ArrowDownTrayIcon />
                    <span>{intl.formatMessage(globalMessages.request)}</span>
                  </Button>
                )}
              </div>
            </div>
          </Transition>
        </div>
      </div>
      {canQuickRequest && (
        <BookRequestModal
          hardcoverId={book.id}
          show={showRequestModal}
          onComplete={() => setShowRequestModal(false)}
          onCancel={() => setShowRequestModal(false)}
        />
      )}
    </div>
  );
};

export default withProperties(BookCard, { Placeholder });
