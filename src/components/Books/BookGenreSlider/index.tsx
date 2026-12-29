import {
  getBookGenreImage,
  getBookGenreUrl,
} from '@app/components/Books/bookGenres';
import { sliderTitles } from '@app/components/Discover/constants';
import GenreCard from '@app/components/GenreCard';
import Slider from '@app/components/Slider';
import { ArrowRightCircleIcon } from '@heroicons/react/24/outline';
import type { ScriptoriumDiscoverVocabulary } from '@server/books/api/scriptorium';
import Link from 'next/link';
import React from 'react';
import { useIntl } from 'react-intl';
import useSWR from 'swr';

const BookGenreSlider = () => {
  const intl = useIntl();
  const { data, error } = useSWR<ScriptoriumDiscoverVocabulary>(
    '/api/v1/book/discover/vocabulary',
    {
      refreshInterval: 0,
      revalidateOnFocus: false,
    }
  );

  if ((error && !data) || data?.genres.length === 0) {
    return null;
  }

  return (
    <>
      <div className="slider-header">
        <Link href="/discover/books/genres" className="slider-title">
          <span>{intl.formatMessage(sliderTitles.bookgenres)}</span>
          <ArrowRightCircleIcon />
        </Link>
      </div>
      <Slider
        sliderKey="book-genres"
        isLoading={!data}
        isEmpty={false}
        items={(data?.genres ?? []).map((genre) => (
          <GenreCard
            key={`book-genre-${genre.key}`}
            name={genre.label}
            image={getBookGenreImage(genre.key)}
            url={getBookGenreUrl(genre.key)}
          />
        ))}
        placeholder={<GenreCard.Placeholder />}
        emptyMessage=""
      />
    </>
  );
};

export default React.memo(BookGenreSlider);
