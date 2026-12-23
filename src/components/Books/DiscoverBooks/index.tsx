import {
  getBookBrowseState,
  getBookListEndpoint,
  orderBookLists,
  resolveBookListSlug,
  withBookIds,
} from '@app/components/Books/bookBrowse';
import BookFilterSlideover from '@app/components/Books/BookFilterSlideover';
import {
  BOOK_DISCOVER_ENDPOINT,
  BOOK_SORT_PARAM,
  BOOK_SORTS,
  countActiveBookFilters,
  getBookDiscoverOptions,
  hasActiveBookFilters,
  readBookFilters,
  readBookSort,
  type BookSort,
} from '@app/components/Books/bookFilters';
import type { BookListResult } from '@app/components/Books/bookList';
import Button from '@app/components/Common/Button';
import Header from '@app/components/Common/Header';
import ListView from '@app/components/Common/ListView';
import LoadingSpinner from '@app/components/Common/LoadingSpinner';
import PageTitle from '@app/components/Common/PageTitle';
import useDiscover from '@app/hooks/useDiscover';
import useSettings from '@app/hooks/useSettings';
import { useUpdateQueryParams } from '@app/hooks/useUpdateQueryParams';
import ErrorPage from '@app/pages/_error';
import defineMessages from '@app/utils/defineMessages';
import { BarsArrowDownIcon, FunnelIcon } from '@heroicons/react/24/solid';
import type { ScriptoriumListSummary } from '@server/books/api/scriptorium';
import { useRouter } from 'next/router';
import { useMemo, useState } from 'react';
import { useIntl } from 'react-intl';
import useSWR from 'swr';

const messages = defineMessages('components.Books.DiscoverBooks', {
  discoverbooks: 'Books',
  show: 'Show',
  sortBy: 'Sort by',
  activefilters:
    '{count, plural, one {# Active Filter} other {# Active Filters}}',
  sortPopular: 'Popular',
  sortRating: 'Highest Rated',
  sortNewest: 'Newest',
  sortRead: 'Most Read',
});

const sortMessages: Record<BookSort, (typeof messages)[keyof typeof messages]> =
  {
    popular: messages.sortPopular,
    rating: messages.sortRating,
    newest: messages.sortNewest,
    read: messages.sortRead,
  };

/** One infinite grid of book cards: a chart (no options) or the filtered catalogue. */
const BookGrid = ({
  endpoint,
  options,
}: {
  endpoint: string;
  options?: Record<string, string>;
}) => {
  const {
    isLoadingInitialData,
    isLoadingMore,
    isReachingEnd,
    titles,
    fetchMore,
    error,
  } = useDiscover<BookListResult>(endpoint, options);
  const books = withBookIds(titles);
  const state = getBookBrowseState({
    loading: isLoadingInitialData,
    error,
    entryCount: books.length,
  });

  if (state === 'error') {
    return <ErrorPage statusCode={500} />;
  }

  if (state === 'loading') {
    return <LoadingSpinner />;
  }

  return (
    <ListView
      items={books}
      isEmpty={state === 'empty'}
      isLoading={isLoadingMore && books.length > 0}
      isReachingEnd={isReachingEnd}
      onScrollBottom={fetchMore}
    />
  );
};

const DiscoverBooks = () => {
  const intl = useIntl();
  const router = useRouter();
  const settings = useSettings();
  const updateQueryParams = useUpdateQueryParams({});
  const booksEnabled = settings.currentSettings.booksEnabled;

  const {
    data: catalogue,
    error: listsError,
    isLoading: listsLoading,
  } = useSWR<ScriptoriumListSummary[]>(
    booksEnabled ? '/api/v1/book/lists' : null
  );
  const lists = useMemo(() => orderBookLists(catalogue ?? []), [catalogue]);
  const slug = resolveBookListSlug(lists, router.query.list);
  const [showFilters, setShowFilters] = useState(false);
  const filters = useMemo(() => readBookFilters(router.query), [router.query]);
  const sort = readBookSort(router.query);
  // Any filter switches from the chart to the whole catalogue; clearing them returns to the chart,
  // whose `list` parameter is left untouched while filtering.
  const filtering = hasActiveBookFilters(filters);
  const discoverOptions = useMemo(
    () => getBookDiscoverOptions(filters, sort),
    [filters, sort]
  );

  if (!booksEnabled) {
    return <ErrorPage statusCode={404} />;
  }

  const catalogueState = getBookBrowseState({
    loading: listsLoading,
    error: listsError,
    entryCount: lists.length,
  });

  if (catalogueState === 'error') {
    return <ErrorPage statusCode={500} />;
  }

  const title = intl.formatMessage(messages.discoverbooks);

  return (
    <>
      <PageTitle title={title} />
      <div className="mb-4 flex flex-col justify-between lg:flex-row lg:items-end">
        <Header>{title}</Header>
        <div className="mt-2 flex flex-grow flex-col sm:flex-row lg:flex-grow-0">
          {(filtering || slug) && (
            <div className="mb-2 flex flex-grow sm:mb-0 sm:mr-2 lg:flex-grow-0">
              <span className="inline-flex cursor-default items-center rounded-l-md border border-r-0 border-gray-500 bg-gray-800 px-3 text-gray-100 sm:text-sm">
                <BarsArrowDownIcon className="h-6 w-6" />
              </span>
              {filtering ? (
                <select
                  id="bookSort"
                  name="bookSort"
                  aria-label={intl.formatMessage(messages.sortBy)}
                  className="rounded-r-only"
                  value={sort}
                  onChange={(e) =>
                    updateQueryParams(BOOK_SORT_PARAM, e.target.value)
                  }
                  data-testid="books-sort-select"
                >
                  {BOOK_SORTS.map((option) => (
                    <option key={option} value={option}>
                      {intl.formatMessage(sortMessages[option])}
                    </option>
                  ))}
                </select>
              ) : (
                <select
                  id="list"
                  name="list"
                  aria-label={intl.formatMessage(messages.show)}
                  className="rounded-r-only"
                  value={slug}
                  onChange={(e) => updateQueryParams('list', e.target.value)}
                  data-testid="books-list-select"
                >
                  {lists.map((list) => (
                    <option key={list.slug} value={list.slug}>
                      {list.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}
          <BookFilterSlideover
            filters={filters}
            show={showFilters}
            onClose={() => setShowFilters(false)}
          />
          <div className="mb-2 flex flex-grow sm:mb-0 lg:flex-grow-0">
            <Button
              onClick={() => setShowFilters(true)}
              className="w-full"
              data-testid="books-filters-button"
            >
              <FunnelIcon />
              <span>
                {intl.formatMessage(messages.activefilters, {
                  count: countActiveBookFilters(filters),
                })}
              </span>
            </Button>
          </div>
        </div>
      </div>
      {filtering ? (
        <BookGrid
          key={JSON.stringify(discoverOptions)}
          endpoint={BOOK_DISCOVER_ENDPOINT}
          options={discoverOptions}
        />
      ) : catalogueState === 'loading' ? (
        <LoadingSpinner />
      ) : slug ? (
        <BookGrid key={slug} endpoint={getBookListEndpoint(slug)} />
      ) : (
        <ListView items={[]} isEmpty onScrollBottom={() => undefined} />
      )}
    </>
  );
};

export default DiscoverBooks;
