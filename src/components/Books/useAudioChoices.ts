import type { BookAudioChoice } from '@server/books/interfaces/book';
import useSWR from 'swr';

export const audioChoicesKey = (hardcoverId: number | string) =>
  `/api/v1/book/${hardcoverId}/audiobooks`;

/**
 * The book's Audible choices, loaded apart from the book because the lookup can be slow. On failure there are
 * no choices and the Hardcover editions are offered; it is not retried, so the options never change mid-pick.
 */
const useAudioChoices = (hardcoverId?: number | string) => {
  const { data, error } = useSWR<BookAudioChoice[]>(
    hardcoverId ? audioChoicesKey(hardcoverId) : null,
    { shouldRetryOnError: false, revalidateOnFocus: false }
  );

  return { audioChoices: data, isLoading: !data && !error };
};

export default useAudioChoices;
