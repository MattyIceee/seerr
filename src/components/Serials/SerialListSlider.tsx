import SerialCard from '@app/components/Serials/SerialCard';
import {
  serialBase,
  type SerialCardItem,
  type SerialMedia,
} from '@app/components/Serials/serials';
import Slider from '@app/components/Slider';
import TitleCard from '@app/components/TitleCard';
import useDiscover from '@app/hooks/useDiscover';
import { ArrowRightCircleIcon } from '@heroicons/react/24/outline';
import Link from 'next/link';

interface SerialListSliderProps {
  media: SerialMedia;
  slug: string;
  title: string;
  sliderKey: string;
}

/** A scriptorium manga or comic list as a Discover slider (fork). */
const SerialListSlider = ({
  media,
  slug,
  title,
  sliderKey,
}: SerialListSliderProps) => {
  const { titles, isLoadingInitialData, error } = useDiscover<SerialCardItem>(
    `${serialBase(media)}/lists/${encodeURIComponent(slug)}`
  );

  if (
    (error && titles.length === 0) ||
    (!isLoadingInitialData && !titles.length)
  ) {
    return null;
  }

  return (
    <>
      <div className="slider-header">
        <Link
          href={`/discover/${media}?list=${encodeURIComponent(slug)}`}
          className="slider-title min-w-0 pr-16"
        >
          <span className="truncate">{title}</span>
          <ArrowRightCircleIcon />
        </Link>
      </div>
      <Slider
        sliderKey={sliderKey}
        isLoading={isLoadingInitialData}
        placeholder={<TitleCard.Placeholder />}
        items={titles.slice(0, 20).map((item) => (
          <SerialCard key={`${item.mediaType}-${item.id}`} item={item} />
        ))}
      />
    </>
  );
};

export default SerialListSlider;
