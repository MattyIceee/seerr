import ListView from '@app/components/Common/ListView';
import LoadingSpinner from '@app/components/Common/LoadingSpinner';
import type { SerialCardItem } from '@app/components/Serials/serials';
import useDiscover from '@app/hooks/useDiscover';
import ErrorPage from '@app/pages/_error';

/** One infinite grid of manga or comic cards: a list (no options) or discover with filters. */
const SerialGrid = ({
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
    isEmpty,
    titles,
    fetchMore,
    error,
  } = useDiscover<SerialCardItem>(endpoint, options);

  if (error && titles.length === 0) {
    return <ErrorPage statusCode={500} />;
  }
  if (isLoadingInitialData) {
    return <LoadingSpinner />;
  }

  return (
    <ListView
      items={titles}
      isEmpty={isEmpty}
      isLoading={isLoadingMore && titles.length > 0}
      isReachingEnd={isReachingEnd}
      onScrollBottom={fetchMore}
    />
  );
};

export default SerialGrid;
