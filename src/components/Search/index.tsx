import type { BookCardItem } from '@app/components/Books/bookList';
import { interleave } from '@app/components/Books/interleave';
import Header from '@app/components/Common/Header';
import ListView from '@app/components/Common/ListView';
import PageTitle from '@app/components/Common/PageTitle';
import type { SerialCardItem } from '@app/components/Serials/serials';
import useDiscover from '@app/hooks/useDiscover';
import useSettings from '@app/hooks/useSettings';
import ErrorPage from '@app/pages/_error';
import defineMessages from '@app/utils/defineMessages';
import type { BookSearchResponse } from '@server/books/lib/search';
import { useRouter } from 'next/router';
import { useIntl } from 'react-intl';
import useSWR from 'swr';

const messages = defineMessages('components.Search', {
  search: 'Search',
  searchresults: 'Search Results',
});

const swrOptions = { revalidateOnFocus: false, shouldRetryOnError: false };

const Search = () => {
  const intl = useIntl();
  const router = useRouter();
  const settings = useSettings();
  const rawQuery = Array.isArray(router.query.query)
    ? router.query.query[0]
    : router.query.query;
  const booksKey = (kind: 'book' | 'related') =>
    settings.currentSettings.booksEnabled && rawQuery
      ? `/api/v1/book/search?query=${encodeURIComponent(rawQuery)}&kind=${kind}`
      : null;

  // Loaded independently of `/api/v1/search` so media never waits for books.
  // A failed request simply leaves the media results as they are.
  const books = useSWR<BookSearchResponse>(booksKey('book'), swrOptions);
  const related = useSWR<BookSearchResponse>(booksKey('related'), swrOptions);
  // Fork: the first page of manga and comic matches, loaded the same way.
  const serialKey = (media: 'manga' | 'comics', enabled: boolean) =>
    enabled && rawQuery
      ? `/api/v1/${media}/search?query=${encodeURIComponent(rawQuery)}`
      : null;
  const manga = useSWR<{ results: SerialCardItem[] }>(
    serialKey('manga', settings.currentSettings.mangaEnabled),
    swrOptions
  );
  const comics = useSWR<{ results: SerialCardItem[] }>(
    serialKey('comics', settings.currentSettings.comicsEnabled),
    swrOptions
  );

  const {
    isLoadingInitialData,
    isEmpty,
    isLoadingMore,
    isReachingEnd,
    titles,
    fetchMore,
    error,
  } = useDiscover<BookSearchResponse['results'][number] | BookCardItem>(
    `/api/v1/search`,
    {
      query: router.query.query,
    },
    { hideAvailable: false, hideBlocklisted: false, hideRequested: false }
  );

  if (error) {
    return <ErrorPage statusCode={500} />;
  }

  const bookItems = [
    ...(books.data?.results ?? []),
    ...(related.data?.results ?? []),
  ];
  const serialItems = [
    ...(manga.data?.results ?? []),
    ...(comics.data?.results ?? []),
  ];
  const items = interleave<
    BookSearchResponse['results'][number] | BookCardItem | SerialCardItem
  >(titles ?? [], [...bookItems, ...serialItems]);

  return (
    <>
      <PageTitle title={intl.formatMessage(messages.search)} />
      <div className="mb-5 mt-1">
        <Header>{intl.formatMessage(messages.searchresults)}</Header>
      </div>
      <ListView
        items={items}
        isEmpty={
          isEmpty &&
          bookItems.length === 0 &&
          serialItems.length === 0 &&
          !books.isLoading &&
          !related.isLoading &&
          !manga.isLoading &&
          !comics.isLoading
        }
        isLoading={
          isLoadingInitialData || (isLoadingMore && (titles?.length ?? 0) > 0)
        }
        isReachingEnd={isReachingEnd}
        onScrollBottom={fetchMore}
      />
    </>
  );
};

export default Search;
