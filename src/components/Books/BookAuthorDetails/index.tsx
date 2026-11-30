import { getLifespan } from '@app/components/Books/bookInfo';
import type { BookCardItem } from '@app/components/Books/bookList';
import CachedImage from '@app/components/Common/CachedImage';
import ListView from '@app/components/Common/ListView';
import LoadingSpinner from '@app/components/Common/LoadingSpinner';
import PageTitle from '@app/components/Common/PageTitle';
import useDiscover from '@app/hooks/useDiscover';
import useSettings from '@app/hooks/useSettings';
import ErrorPage from '@app/pages/_error';
import defineMessages from '@app/utils/defineMessages';
import { UserIcon } from '@heroicons/react/24/solid';
import type { BookAuthorDetails as BookAuthorDetailsType } from '@server/books/interfaces/book';
import axios from 'axios';
import { useRouter } from 'next/router';
import { useState } from 'react';
import { useIntl } from 'react-intl';
import TruncateMarkup from 'react-truncate-markup';
import useSWR from 'swr';

const messages = defineMessages('components.Books.BookAuthorDetails', {
  born: 'Born {year}',
  lifespan: '{born} – {died}',
  books: 'Books',
});

const AuthorBooks = ({ authorId }: { authorId: string }) => {
  const {
    titles,
    isEmpty,
    isLoadingInitialData,
    isLoadingMore,
    isReachingEnd,
    fetchMore,
  } = useDiscover<BookCardItem>(`/api/v1/book/author/${authorId}/books`);

  return (
    <ListView
      items={titles}
      isEmpty={isEmpty}
      isLoading={
        isLoadingInitialData || (isLoadingMore && (titles?.length ?? 0) > 0)
      }
      isReachingEnd={isReachingEnd}
      onScrollBottom={fetchMore}
    />
  );
};

const BookAuthorDetails = () => {
  const intl = useIntl();
  const router = useRouter();
  const settings = useSettings();
  const booksEnabled = settings.currentSettings.booksEnabled;
  const authorId = router.query.authorId;
  const [showBio, setShowBio] = useState(false);

  const { data, error } = useSWR<BookAuthorDetailsType>(
    booksEnabled && authorId ? `/api/v1/book/author/${authorId}` : null
  );
  if (!booksEnabled) {
    return <ErrorPage statusCode={404} />;
  }

  if (!data && !error) {
    return <LoadingSpinner />;
  }

  if (!data) {
    return (
      <ErrorPage
        statusCode={axios.isAxiosError(error) ? error.response?.status : 500}
      />
    );
  }

  const lifespan = getLifespan(data);
  const lifespanText =
    lifespan.born !== undefined && lifespan.died !== undefined
      ? intl.formatMessage(messages.lifespan, {
          born: lifespan.born,
          died: lifespan.died,
        })
      : lifespan.born !== undefined
        ? intl.formatMessage(messages.born, { year: lifespan.born })
        : undefined;

  return (
    <>
      <PageTitle title={data.name} />
      <div
        className={`relative z-10 mb-8 mt-4 flex flex-col items-center lg:flex-row ${
          data.bio ? 'lg:items-start' : ''
        }`}
        data-testid="book-author-details"
      >
        <div className="relative mb-6 mr-0 flex h-36 w-36 flex-shrink-0 items-center justify-center overflow-hidden rounded-full bg-gray-800 ring-1 ring-gray-700 lg:mb-0 lg:mr-6 lg:h-44 lg:w-44">
          {data.coverUrl ? (
            <CachedImage
              type="hardcover"
              src={data.coverUrl}
              alt=""
              style={{ width: '100%', height: '100%', objectFit: 'cover' }}
              fill
            />
          ) : (
            <UserIcon className="h-20 w-20 text-gray-500" />
          )}
        </div>
        <div className="w-full text-center text-gray-300 lg:text-left">
          <h1 className="text-3xl text-white lg:text-4xl">{data.name}</h1>
          {lifespanText && (
            <div className="mb-2 mt-3 text-xs text-white sm:text-sm lg:text-base">
              {lifespanText}
            </div>
          )}
          {data.bio && (
            <div className="relative text-left">
              {/* eslint-disable-next-line jsx-a11y/click-events-have-key-events */}
              <div
                className="group outline-none ring-0"
                onClick={() => setShowBio((show) => !show)}
                role="button"
                tabIndex={-1}
              >
                <TruncateMarkup lines={showBio ? 200 : 6}>
                  <p className="pt-2 text-sm lg:text-base">{data.bio}</p>
                </TruncateMarkup>
              </div>
            </div>
          )}
        </div>
      </div>
      <div className="slider-header">
        <div className="slider-title">
          <span>{intl.formatMessage(messages.books)}</span>
        </div>
      </div>
      <AuthorBooks authorId={String(authorId)} />
    </>
  );
};

export default BookAuthorDetails;
