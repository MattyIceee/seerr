import SerialSlider from '@app/components/Serials/SerialSlider';
import { serialBase, type SerialMedia } from '@app/components/Serials/serials';

interface SerialListSliderProps {
  media: SerialMedia;
  slug: string;
  title: string;
  sliderKey: string;
  onNewTitles?: (titleCount: number) => void;
}

/** A scriptorium manga or comic list as a Discover slider (fork). */
const SerialListSlider = ({
  media,
  slug,
  title,
  sliderKey,
  onNewTitles,
}: SerialListSliderProps) => (
  <SerialSlider
    sliderKey={sliderKey}
    title={title}
    url={`${serialBase(media)}/lists/${encodeURIComponent(slug)}?page=1`}
    linkUrl={`/discover/${media}?list=${encodeURIComponent(slug)}`}
    onNewTitles={onNewTitles}
  />
);

export default SerialListSlider;
