import ListView from '@app/components/Common/ListView';
import LoadingSpinner from '@app/components/Common/LoadingSpinner';
import useSettings from '@app/hooks/useSettings';
import defineMessages from '@app/utils/defineMessages';
import type { BookSearchResponse } from '@server/books/lib/search';
import { useIntl } from 'react-intl';
import useSWR from 'swr';

const messages = defineMessages('components.Books.BookSearchResults', {
  books: 'Books',
  loadfailed: "Couldn't load books",
});

const noop = () => undefined;

interface BookSearchResultsProps {
  query?: string | string[];
}

/**
 * Book results for the search page. Loaded independently of `/api/v1/search`
 * so movie and TV results never wait for it. Only the first page is shown.
 */
const BookSearchResults = ({ query }: BookSearchResultsProps) => {
  const intl = useIntl();
  const settings = useSettings();
  const queryString = Array.isArray(query) ? query[0] : query;
  const enabled = settings.currentSettings.booksEnabled && !!queryString;
  const key = (kind: 'book' | 'related') =>
    enabled
      ? `/api/v1/book/search?query=${encodeURIComponent(
          queryString as string
        )}&kind=${kind}`
      : null;
  const swrOptions = {
    revalidateOnFocus: false,
    shouldRetryOnError: false,
  };

  // Books come first and fast; authors and series arrive separately.
  const books = useSWR<BookSearchResponse>(key('book'), swrOptions);
  const related = useSWR<BookSearchResponse>(key('related'), swrOptions);

  if (!enabled) {
    return null;
  }

  const items = [
    ...(books.data?.results ?? []),
    ...(related.data?.results ?? []),
  ];
  const isLoading = books.isLoading || related.isLoading;

  if (!isLoading && items.length === 0 && !books.error) {
    return null;
  }

  return (
    <section className="mt-8">
      <div className="slider-title">
        <span>{intl.formatMessage(messages.books)}</span>
      </div>
      {books.error && items.length === 0 && !isLoading ? (
        <div className="text-sm text-gray-400">
          {intl.formatMessage(messages.loadfailed)}
        </div>
      ) : (
        <>
          {items.length > 0 && (
            <ListView
              items={items}
              isReachingEnd
              onScrollBottom={noop}
              isLoading={false}
            />
          )}
          {isLoading && (
            <div className={items.length > 0 ? 'mt-4' : ''}>
              <LoadingSpinner />
            </div>
          )}
        </>
      )}
    </section>
  );
};

export default BookSearchResults;
