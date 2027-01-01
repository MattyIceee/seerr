import BookTitleCard from '@app/components/Books/BookTitleCard';
import SerialTitleCard from '@app/components/Serials/SerialTitleCard';
import Slider from '@app/components/Slider';
import TmdbTitleCard from '@app/components/TitleCard/TmdbTitleCard';
import useSettings from '@app/hooks/useSettings';
import { Permission, useUser } from '@app/hooks/useUser';
import defineMessages from '@app/utils/defineMessages';
import type { MediaResultsResponse } from '@server/interfaces/api/mediaInterfaces';
import { useIntl } from 'react-intl';
import useSWR from 'swr';

const messages = defineMessages('components.Discover.RecentlyAddedSlider', {
  recentlyAdded: 'Recently Added',
});

const RecentlyAddedSlider = () => {
  const intl = useIntl();
  const { hasPermission } = useUser();
  const { booksEnabled, mangaEnabled, comicsEnabled } =
    useSettings().currentSettings;
  const { data: media, error: mediaError } = useSWR<MediaResultsResponse>(
    '/api/v1/media?filter=allavailable&take=20&sort=mediaAdded',
    { revalidateOnMount: true }
  );

  if (
    (media && !media.results.length && !mediaError) ||
    !hasPermission([Permission.MANAGE_REQUESTS, Permission.RECENT_VIEW], {
      type: 'or',
    })
  ) {
    return null;
  }

  return (
    <>
      <div className="slider-header">
        <div className="slider-title">
          <span>{intl.formatMessage(messages.recentlyAdded)}</span>
        </div>
      </div>
      <Slider
        sliderKey="media"
        isLoading={!media}
        items={(media?.results ?? [])
          .filter((item) => item.mediaType !== 'book' || booksEnabled)
          .filter((item) => item.mediaType !== 'manga' || mangaEnabled)
          .filter((item) => item.mediaType !== 'comic' || comicsEnabled)
          .map((item) =>
            (item.mediaType === 'manga' || item.mediaType === 'comic') &&
            item.externalId ? (
              <SerialTitleCard
                key={`media-slider-item-${item.id}`}
                type={item.mediaType}
                seriesId={item.externalId}
              />
            ) : item.mediaType === 'book' && item.hardcoverId ? (
              <BookTitleCard
                key={`media-slider-item-${item.id}`}
                hardcoverId={item.hardcoverId}
              />
            ) : (
              <TmdbTitleCard
                key={`media-slider-item-${item.id}`}
                id={item.id}
                tmdbId={item.tmdbId}
                tvdbId={item.tvdbId}
                type={item.mediaType}
              />
            )
          )}
      />
    </>
  );
};

export default RecentlyAddedSlider;
