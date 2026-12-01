import BookCard from '@app/components/Books/BookCard';
import { formatSeriesPosition } from '@app/components/Books/bookInfo';
import Header from '@app/components/Common/Header';
import LoadingSpinner from '@app/components/Common/LoadingSpinner';
import PageTitle from '@app/components/Common/PageTitle';
import useSettings from '@app/hooks/useSettings';
import globalMessages from '@app/i18n/globalMessages';
import ErrorPage from '@app/pages/_error';
import defineMessages from '@app/utils/defineMessages';
import type { BookSeriesDetails as BookSeriesDetailsType } from '@server/books/interfaces/book';
import axios from 'axios';
import { useRouter } from 'next/router';
import { useIntl } from 'react-intl';
import useSWR from 'swr';

const messages = defineMessages('components.Books.BookSeriesDetails', {
  byAuthor: 'by {author}',
  bookCount: '{count, plural, one {# book} other {# books}}',
  position: '#{position}',
});

const BookSeriesDetails = () => {
  const intl = useIntl();
  const router = useRouter();
  const settings = useSettings();
  const booksEnabled = settings.currentSettings.booksEnabled;
  const seriesId = router.query.seriesId;

  const { data, error } = useSWR<BookSeriesDetailsType>(
    booksEnabled && seriesId ? `/api/v1/book/series/${seriesId}` : null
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

  return (
    <>
      <PageTitle title={data.name} />
      <div className="mb-5 mt-1" data-testid="book-series-details">
        <Header
          subtext={[
            data.authorName
              ? intl.formatMessage(messages.byAuthor, {
                  author: data.authorName,
                })
              : undefined,
            intl.formatMessage(messages.bookCount, { count: data.booksCount }),
          ]
            .filter(Boolean)
            .join(' | ')}
        >
          {data.name}
        </Header>
      </div>
      {data.books.length === 0 ? (
        <div className="mt-64 w-full text-center text-2xl text-gray-400">
          {intl.formatMessage(globalMessages.noresults)}
        </div>
      ) : (
        <ul className="cards-vertical">
          {data.books.map((book) => (
            <li key={`series-book-${book.id}`}>
              <BookCard book={book} canExpand />
              {book.position !== undefined && (
                <div
                  className="mt-1 w-full truncate text-center text-xs text-gray-300"
                  data-testid="book-series-position"
                >
                  {intl.formatMessage(messages.position, {
                    position: formatSeriesPosition(book.position),
                  })}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
};

export default BookSeriesDetails;
