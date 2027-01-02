import { sliderTitles } from '@app/components/Discover/constants';
import GenreCard from '@app/components/GenreCard';
import { serialBase, type SerialMedia } from '@app/components/Serials/serials';
import { serialGenreCards } from '@app/components/Serials/serialSliders';
import Slider from '@app/components/Slider';
import { ArrowRightCircleIcon } from '@heroicons/react/24/outline';
import type { ComicGenre, MangaGenre } from '@server/serials/api/scriptorium';
import Link from 'next/link';
import React from 'react';
import { useIntl } from 'react-intl';
import useSWR from 'swr';

/**
 * Manga or Comic Genres (fork): a row of genre cards like Movie, Series and Book Genres, each showing the cover of a
 * popular (manga) or recent (comics) series in the genre. Comic genres appear as the Metron mirror fills them in.
 */
const SerialGenreSlider = ({ media }: { media: SerialMedia }) => {
  const intl = useIntl();
  const { data, error } = useSWR<(MangaGenre | ComicGenre)[]>(
    `${serialBase(media)}/genres`,
    { refreshInterval: 0, revalidateOnFocus: false }
  );
  const cards = serialGenreCards(media, data ?? []);

  if ((error && !data) || (data && cards.length === 0)) {
    return null;
  }

  return (
    <>
      <div className="slider-header">
        <Link href={`/discover/${media}/genres`} className="slider-title">
          <span>
            {intl.formatMessage(
              media === 'manga'
                ? sliderTitles.mangagenres
                : sliderTitles.comicgenres
            )}
          </span>
          <ArrowRightCircleIcon />
        </Link>
      </div>
      <Slider
        sliderKey={`${media}-genres`}
        isLoading={!data}
        isEmpty={false}
        items={cards.map((genre) => (
          <GenreCard
            key={`${media}-genre-${genre.id}`}
            name={genre.name}
            image={genre.image}
            imageType="serial"
            url={genre.url}
          />
        ))}
        placeholder={<GenreCard.Placeholder />}
        emptyMessage=""
      />
    </>
  );
};

export default React.memo(SerialGenreSlider);
