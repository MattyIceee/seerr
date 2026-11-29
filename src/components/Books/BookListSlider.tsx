import CachedImage from '@app/components/Common/CachedImage';
import StatusBadgeMini from '@app/components/Common/StatusBadgeMini';
import Slider from '@app/components/Slider';
import useDiscover from '@app/hooks/useDiscover';
import { MediaStatus } from '@server/constants/media';
import { useEffect } from 'react';
import type { BookListResult } from './bookList';

interface BookListSliderProps {
  slug: string;
  title: string;
  sliderKey: string;
  onNewTitles?: (titleCount: number) => void;
}

const BookListCard = ({ book }: { book: BookListResult }) => {
  const status = book.mediaInfo?.status;

  return (
    <div className="w-36 sm:w-36 md:w-44" data-testid="book-list-card">
      <div
        className="relative overflow-hidden rounded-xl bg-gray-800 shadow ring-1 ring-gray-700"
        style={{ paddingBottom: '150%' }}
      >
        <CachedImage
          type="tmdb"
          className="absolute inset-0 h-full w-full"
          src={book.coverUrl || '/images/seerr_poster_not_found_logo_top.png'}
          alt={book.title}
          fill
          sizes="(max-width: 640px) 9rem, 11rem"
          style={{ objectFit: 'cover' }}
        />
        {status && status !== MediaStatus.UNKNOWN && (
          <div className="absolute right-2 top-2">
            <StatusBadgeMini status={status} shrink />
          </div>
        )}
      </div>
      <div className="mt-2 text-sm font-medium text-gray-200">
        {book.releaseYear}
      </div>
      <h2 className="truncate font-semibold text-white" title={book.title}>
        {book.title}
      </h2>
      <div className="truncate text-xs text-gray-400">
        {book.authors.map((author) => author.name).join(', ')}
      </div>
    </div>
  );
};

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
      <div className="slider-title">
        <span className="truncate">{title}</span>
      </div>
      <Slider
        sliderKey={sliderKey}
        isLoading={isLoadingInitialData}
        items={titles.slice(0, 20).map((book) => (
          <BookListCard key={book.id} book={book} />
        ))}
      />
    </>
  );
};

export default BookListSlider;
