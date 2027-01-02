import SerialCard from '@app/components/Serials/SerialCard';
import type { SerialCardItem } from '@app/components/Serials/serials';
import Slider from '@app/components/Slider';
import TitleCard from '@app/components/TitleCard';
import { ArrowRightCircleIcon } from '@heroicons/react/24/outline';
import type { SerialPage } from '@server/serials/api/scriptorium';
import Link from 'next/link';
import { useEffect } from 'react';
import useSWR from 'swr';

interface SerialSliderProps {
  sliderKey: string;
  title: string;
  /** A manga or comic list or discover URL (first page). */
  url: string;
  linkUrl: string;
  onNewTitles?: (titleCount: number) => void;
}

/** A row of manga or comic cards from any list or discover URL (fork), laid out like `MediaSlider`. */
const SerialSlider = ({
  sliderKey,
  title,
  url,
  linkUrl,
  onNewTitles,
}: SerialSliderProps) => {
  const { data, error } = useSWR<SerialPage<SerialCardItem>>(url, {
    revalidateOnFocus: false,
  });
  const titles = data?.results ?? [];

  useEffect(() => {
    if (onNewTitles && data) {
      onNewTitles(data.results.length);
    }
  }, [data, onNewTitles]);

  if ((error && !data) || (data && titles.length === 0)) {
    return null;
  }

  return (
    <>
      <div className="slider-header">
        <Link href={linkUrl} className="slider-title min-w-0 pr-16">
          <span className="truncate">{title}</span>
          <ArrowRightCircleIcon />
        </Link>
      </div>
      <Slider
        sliderKey={sliderKey}
        isLoading={!data && !error}
        placeholder={<TitleCard.Placeholder />}
        items={titles.slice(0, 20).map((item) => (
          <SerialCard key={`${item.mediaType}-${item.id}`} item={item} />
        ))}
      />
    </>
  );
};

export default SerialSlider;
