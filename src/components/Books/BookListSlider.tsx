import BookCard from '@app/components/Books/BookCard';
import Slider from '@app/components/Slider';
import useDiscover from '@app/hooks/useDiscover';
import { ArrowRightCircleIcon } from '@heroicons/react/24/outline';
import Link from 'next/link';
import { useEffect } from 'react';
import type { BookListResult } from './bookList';

interface BookListSliderProps {
  slug: string;
  title: string;
  sliderKey: string;
  onNewTitles?: (titleCount: number) => void;
}

const BookListSlider = ({
  slug,
  title,
  sliderKey,
  onNewTitles,
}: BookListSliderProps) => {
  const { titles, isLoadingInitialData, error } = useDiscover<BookListResult>(
    `/api/v1/book/lists/${encodeURIComponent(slug)}`
  );

  useEffect(() => {
    onNewTitles?.(titles.length);
  }, [onNewTitles, titles.length]);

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
          href={`/discover/books?list=${encodeURIComponent(slug)}`}
          className="slider-title min-w-0 pr-16"
        >
          <span className="truncate">{title}</span>
          <ArrowRightCircleIcon />
        </Link>
      </div>
      <Slider
        sliderKey={sliderKey}
        isLoading={isLoadingInitialData}
        placeholder={<BookCard.Placeholder />}
        items={titles.slice(0, 20).map((book) => (
          <BookCard key={book.id} book={book} />
        ))}
      />
    </>
  );
};

export default BookListSlider;
