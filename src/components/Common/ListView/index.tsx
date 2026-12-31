import BookCard from '@app/components/Books/BookCard';
import type { BookCardItem } from '@app/components/Books/bookList';
import CachedImage from '@app/components/Common/CachedImage';
import PersonCard from '@app/components/PersonCard';
import SerialCard from '@app/components/Serials/SerialCard';
import type { SerialCardItem } from '@app/components/Serials/serials';
import TitleCard from '@app/components/TitleCard';
import TmdbTitleCard from '@app/components/TitleCard/TmdbTitleCard';
import { Permission, useUser } from '@app/hooks/useUser';
import useVerticalScroll from '@app/hooks/useVerticalScroll';
import globalMessages from '@app/i18n/globalMessages';
import type {
  BookSearchResponse,
  HardcoverCollectionResult,
  HardcoverPersonResult,
} from '@server/books/lib/search';
import { MediaStatus } from '@server/constants/media';
import type { WatchlistItem } from '@server/interfaces/api/discoverInterfaces';
import type { MovieResult, TvResult } from '@server/models/Search';
import Link from 'next/link';
import { useIntl } from 'react-intl';

type ListViewProps = {
  items?: (
    | BookSearchResponse['results'][number]
    | HardcoverPersonResult
    | HardcoverCollectionResult
    | BookCardItem
    | SerialCardItem
  )[];
  plexItems?: WatchlistItem[];
  isEmpty?: boolean;
  isLoading?: boolean;
  isReachingEnd?: boolean;
  onScrollBottom: () => void;
  mutateParent?: () => void;
};

const ListView = ({
  items,
  isEmpty,
  isLoading,
  onScrollBottom,
  isReachingEnd,
  plexItems,
  mutateParent,
}: ListViewProps) => {
  const intl = useIntl();
  const { hasPermission } = useUser();
  useVerticalScroll(onScrollBottom, !isLoading && !isEmpty && !isReachingEnd);

  const blocklistVisibility = hasPermission(
    [Permission.MANAGE_BLOCKLIST, Permission.VIEW_BLOCKLIST],
    { type: 'or' }
  );

  return (
    <>
      {isEmpty && (
        <div className="mt-64 w-full text-center text-2xl text-gray-400">
          {intl.formatMessage(globalMessages.noresults)}
        </div>
      )}
      <ul className="cards-vertical">
        {plexItems?.map((title, index) => {
          return (
            <li key={`${title.ratingKey}-${index}`}>
              <TmdbTitleCard
                id={title.tmdbId}
                tmdbId={title.tmdbId}
                type={title.mediaType}
                isAddedToWatchlist={true}
                canExpand
                mutateParent={mutateParent}
              />
            </li>
          );
        })}
        {items
          ?.filter((title) => {
            if (!blocklistVisibility)
              return (
                (title as TvResult | MovieResult).mediaInfo?.status !==
                MediaStatus.BLOCKLISTED
              );
            return title;
          })
          .map((title, index) => {
            let titleCard: React.ReactNode;

            switch (title.mediaType) {
              case 'movie':
                titleCard = (
                  <TitleCard
                    key={title.id}
                    id={title.id}
                    isAddedToWatchlist={
                      title.mediaInfo?.watchlists?.length ?? 0
                    }
                    image={title.posterPath}
                    status={title.mediaInfo?.status}
                    summary={title.overview}
                    title={title.title}
                    userScore={title.voteAverage}
                    year={title.releaseDate}
                    mediaType={title.mediaType}
                    inProgress={
                      (title.mediaInfo?.downloadStatus ?? []).length > 0
                    }
                    canExpand
                  />
                );
                break;
              case 'tv':
                titleCard = (
                  <TitleCard
                    key={title.id}
                    id={title.id}
                    isAddedToWatchlist={
                      title.mediaInfo?.watchlists?.length ?? 0
                    }
                    image={title.posterPath}
                    status={title.mediaInfo?.status}
                    summary={title.overview}
                    title={title.name}
                    userScore={title.voteAverage}
                    year={title.firstAirDate}
                    mediaType={title.mediaType}
                    inProgress={
                      (title.mediaInfo?.downloadStatus ?? []).length > 0
                    }
                    canExpand
                  />
                );
                break;
              case 'book':
                titleCard = <BookCard key={title.id} book={title} canExpand />;
                break;
              case 'manga':
              case 'comic':
                titleCard = <SerialCard item={title} canExpand />;
                break;
              case 'collection':
                titleCard =
                  'source' in title && title.source === 'hardcover' ? (
                    <Link
                      href={`/book/series/${title.id}`}
                      className="group block w-full"
                    >
                      <div
                        className="relative transform-gpu overflow-hidden rounded-xl bg-gray-800 shadow ring-1 ring-gray-700 transition duration-300 group-hover:scale-105 group-hover:shadow-lg group-hover:ring-gray-500"
                        style={{ paddingBottom: '150%' }}
                      >
                        <CachedImage
                          type="hardcover"
                          className="absolute inset-0 h-full w-full"
                          src="/images/seerr_poster_not_found_logo_top.png"
                          alt=""
                          fill
                          sizes="(max-width: 640px) 9rem, 11rem"
                          style={{ objectFit: 'cover' }}
                        />
                        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-gray-900 via-gray-900/80 to-transparent p-2 pt-12">
                          <h2 className="whitespace-normal text-xl font-bold leading-tight text-white">
                            {title.name}
                          </h2>
                          {title.authorName && (
                            <div className="truncate text-xs text-gray-300">
                              {title.authorName}
                            </div>
                          )}
                        </div>
                      </div>
                    </Link>
                  ) : (
                    <TitleCard
                      id={title.id}
                      image={title.posterPath}
                      summary={title.overview}
                      title={title.title}
                      mediaType={title.mediaType}
                      canExpand
                    />
                  );
                break;
              case 'person':
                titleCard = (
                  <PersonCard
                    personId={title.id}
                    name={title.name}
                    profilePath={title.profilePath}
                    profileUrl={
                      'source' in title && title.source === 'hardcover'
                        ? (title.coverUrl ?? undefined)
                        : undefined
                    }
                    href={
                      'source' in title && title.source === 'hardcover'
                        ? `/book/author/${title.id}`
                        : undefined
                    }
                    canExpand
                  />
                );
                break;
            }

            return (
              <li key={`${title.mediaType}-${title.id}-${index}`}>
                {titleCard}
              </li>
            );
          })}
        {isLoading &&
          !isReachingEnd &&
          [...Array(20)].map((_item, i) => (
            <li key={`placeholder-${i}`}>
              <TitleCard.Placeholder canExpand />
            </li>
          ))}
      </ul>
    </>
  );
};

export default ListView;
