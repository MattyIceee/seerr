import SerialCard from '@app/components/Serials/SerialCard';
import TitleCard from '@app/components/TitleCard';
import type { ComicSeries, MangaSeries } from '@server/serials/api/scriptorium';
import { useInView } from 'react-intersection-observer';
import useSWR from 'swr';

interface SerialTitleCardProps {
  type: 'manga' | 'comic';
  /** The MangaBaka or ComicVine series id (`media.externalId`). */
  seriesId: string;
}

/** A manga or comic card for lists that only know the series id, like BookTitleCard (fork). */
const SerialTitleCard = ({ type, seriesId }: SerialTitleCardProps) => {
  const { ref, inView } = useInView({ triggerOnce: true });
  const { data, error } = useSWR<MangaSeries | ComicSeries>(
    inView
      ? `/api/v1/${type === 'manga' ? 'manga' : 'comics'}/series/${seriesId}`
      : null
  );

  if (!data) {
    return error ? null : (
      <div ref={ref}>
        <TitleCard.Placeholder />
      </div>
    );
  }

  return (
    <SerialCard
      item={
        type === 'manga'
          ? { ...(data as MangaSeries), mediaType: 'manga' }
          : {
              ...(data as ComicSeries),
              id: (data as ComicSeries).cvId,
              mediaType: 'comic',
            }
      }
    />
  );
};

export default SerialTitleCard;
