import {
  getBookBrowseState,
  getBookListEndpoint,
  orderBookLists,
  resolveBookListSlug,
  withBookIds,
} from '@app/components/Books/bookBrowse';
import type { BookListResult } from '@app/components/Books/bookList';
import Header from '@app/components/Common/Header';
import ListView from '@app/components/Common/ListView';
import LoadingSpinner from '@app/components/Common/LoadingSpinner';
import PageTitle from '@app/components/Common/PageTitle';
import useDiscover from '@app/hooks/useDiscover';
import useSettings from '@app/hooks/useSettings';
import { useUpdateQueryParams } from '@app/hooks/useUpdateQueryParams';
import ErrorPage from '@app/pages/_error';
import defineMessages from '@app/utils/defineMessages';
import { BarsArrowDownIcon } from '@heroicons/react/24/solid';
import type { ScriptoriumListSummary } from '@server/books/api/scriptorium';
import { useRouter } from 'next/router';
import { useMemo } from 'react';
import { useIntl } from 'react-intl';
import useSWR from 'swr';

const messages = defineMessages('components.Books.DiscoverBooks', {
  discoverbooks: 'Books',
  show: 'Show',
});

const BookListGrid = ({ slug }: { slug: string }) => {
  const {
    isLoadingInitialData,
    isLoadingMore,
    isReachingEnd,
    titles,
    fetchMore,
    error,
  } = useDiscover<BookListResult>(getBookListEndpoint(slug));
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
        {slug && (
          <div className="mt-2 flex flex-grow flex-col sm:flex-row lg:flex-grow-0">
            <div className="mb-2 flex flex-grow sm:mb-0 lg:flex-grow-0">
              <span className="inline-flex cursor-default items-center rounded-l-md border border-r-0 border-gray-500 bg-gray-800 px-3 text-gray-100 sm:text-sm">
                <BarsArrowDownIcon className="h-6 w-6" />
              </span>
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
            </div>
          </div>
        )}
      </div>
      {catalogueState === 'loading' ? (
        <LoadingSpinner />
      ) : slug ? (
        <BookListGrid key={slug} slug={slug} />
      ) : (
        <ListView items={[]} isEmpty onScrollBottom={() => undefined} />
      )}
    </>
  );
};

export default DiscoverBooks;
