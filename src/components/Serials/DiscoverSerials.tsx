import Button from '@app/components/Common/Button';
import Header from '@app/components/Common/Header';
import LoadingSpinner from '@app/components/Common/LoadingSpinner';
import PageTitle from '@app/components/Common/PageTitle';
import ComicFilterSlideover from '@app/components/Serials/ComicFilterSlideover';
import MangaFilterSlideover from '@app/components/Serials/MangaFilterSlideover';
import SerialGrid from '@app/components/Serials/SerialGrid';
import {
  countSerialFilters,
  DEFAULT_SERIAL_SORT,
  readSerialFilters,
  SERIAL_SORTS,
  serialBase,
  type SerialMedia,
} from '@app/components/Serials/serials';
import useSettings from '@app/hooks/useSettings';
import { useUpdateQueryParams } from '@app/hooks/useUpdateQueryParams';
import ErrorPage from '@app/pages/_error';
import defineMessages from '@app/utils/defineMessages';
import { BarsArrowDownIcon, FunnelIcon } from '@heroicons/react/24/solid';
import type { SerialListSummary } from '@server/serials/api/scriptorium';
import { useRouter } from 'next/router';
import { useMemo, useState } from 'react';
import { useIntl } from 'react-intl';
import useSWR from 'swr';

const messages = defineMessages('components.Serials.DiscoverSerials', {
  manga: 'Manga',
  comics: 'Comics',
  show: 'Show',
  sortBy: 'Sort by',
  activefilters:
    '{count, plural, one {# Active Filter} other {# Active Filters}}',
  popular: 'Popular',
  rating: 'Highest Rated',
  newest: 'Newest',
  updated: 'Recently Updated',
  rising: 'Rising',
  title: 'Title A–Z',
  name: 'Name A–Z',
  recent: 'Latest Issue',
  issues: 'Most Issues',
});

/**
 * The Manga or Comics section (fork): scriptorium's lists, or discover once any filter is set.
 */
const DiscoverSerials = ({ media }: { media: SerialMedia }) => {
  const intl = useIntl();
  const router = useRouter();
  const settings = useSettings();
  const updateQueryParams = useUpdateQueryParams({});
  const [showFilters, setShowFilters] = useState(false);
  const enabled =
    media === 'manga'
      ? settings.currentSettings.mangaEnabled
      : settings.currentSettings.comicsEnabled;
  const base = serialBase(media);

  const { data: lists, error: listsError } = useSWR<SerialListSummary[]>(
    enabled ? `${base}/lists` : null
  );
  const requested = router.query.list;
  const slug =
    lists?.find((list) => list.slug === requested)?.slug ?? lists?.[0]?.slug;
  const filters = useMemo(
    () => readSerialFilters(media, router.query),
    [media, router.query]
  );
  const filterCount = countSerialFilters(media, filters);

  if (!enabled) {
    return <ErrorPage statusCode={404} />;
  }
  if (listsError && filterCount === 0) {
    return <ErrorPage statusCode={500} />;
  }

  const title = intl.formatMessage(messages[media]);

  return (
    <>
      <PageTitle title={title} />
      <div className="mb-4 flex flex-col justify-between lg:flex-row lg:items-end">
        <Header>{title}</Header>
        <div className="mt-2 flex flex-grow flex-col sm:flex-row lg:flex-grow-0">
          {(filterCount > 0 || !!lists?.length) && (
            <div className="mb-2 flex flex-grow sm:mb-0 sm:mr-2 lg:flex-grow-0">
              <span className="inline-flex cursor-default items-center rounded-l-md border border-r-0 border-gray-500 bg-gray-800 px-3 text-gray-100 sm:text-sm">
                <BarsArrowDownIcon className="h-6 w-6" />
              </span>
              {filterCount > 0 ? (
                <select
                  aria-label={intl.formatMessage(messages.sortBy)}
                  className="rounded-r-only"
                  value={filters.sort ?? DEFAULT_SERIAL_SORT[media]}
                  onChange={(e) => updateQueryParams('sort', e.target.value)}
                  data-testid="serial-sort-select"
                >
                  {SERIAL_SORTS[media].map((sort) => (
                    <option key={sort} value={sort}>
                      {intl.formatMessage(
                        messages[sort as keyof typeof messages]
                      )}
                    </option>
                  ))}
                </select>
              ) : (
                <select
                  aria-label={intl.formatMessage(messages.show)}
                  className="rounded-r-only"
                  value={slug}
                  onChange={(e) => updateQueryParams('list', e.target.value)}
                  data-testid="serial-list-select"
                >
                  {lists?.map((list) => (
                    <option key={list.slug} value={list.slug}>
                      {list.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}
          {media === 'manga' ? (
            <MangaFilterSlideover
              filters={filters}
              show={showFilters}
              onClose={() => setShowFilters(false)}
            />
          ) : (
            <ComicFilterSlideover
              filters={filters}
              show={showFilters}
              onClose={() => setShowFilters(false)}
            />
          )}
          <div className="mb-2 flex flex-grow sm:mb-0 lg:flex-grow-0">
            <Button
              onClick={() => setShowFilters(true)}
              className="w-full"
              data-testid="serial-filters-button"
            >
              <FunnelIcon />
              <span>
                {intl.formatMessage(messages.activefilters, {
                  count: filterCount,
                })}
              </span>
            </Button>
          </div>
        </div>
      </div>
      {filterCount > 0 ? (
        <SerialGrid
          key={JSON.stringify(filters)}
          endpoint={`${base}/discover`}
          options={filters}
        />
      ) : !lists ? (
        <LoadingSpinner />
      ) : (
        slug && (
          <SerialGrid
            key={slug}
            endpoint={`${base}/lists/${encodeURIComponent(slug)}`}
          />
        )
      )}
    </>
  );
};

export default DiscoverSerials;
