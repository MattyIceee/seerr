import BookCard from '@app/components/Books/BookCard';
import type { BookDetails } from '@server/books/interfaces/book';
import { useInView } from 'react-intersection-observer';
import useSWR from 'swr';

interface BookTitleCardProps {
  hardcoverId: number;
}

/** A book card for lists that only know the book's id, like TmdbTitleCard. */
const BookTitleCard = ({ hardcoverId }: BookTitleCardProps) => {
  const { ref, inView } = useInView({ triggerOnce: true });
  const { data: book, error } = useSWR<BookDetails>(
    inView ? `/api/v1/book/${hardcoverId}` : null
  );

  if (!book) {
    return error ? null : (
      <div ref={ref}>
        <BookCard.Placeholder />
      </div>
    );
  }

  return (
    <BookCard
      book={{
        ...book,
        mediaType: 'book',
        hasAudiobook: book.editions.audiobook.length > 0,
        hasEbook: book.editions.ebook.length > 0,
      }}
    />
  );
};

export default BookTitleCard;
