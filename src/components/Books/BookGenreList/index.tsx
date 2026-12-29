import {
  getBookGenreImage,
  getBookGenreUrl,
} from '@app/components/Books/bookGenres';
import Header from '@app/components/Common/Header';
import LoadingSpinner from '@app/components/Common/LoadingSpinner';
import PageTitle from '@app/components/Common/PageTitle';
import { sliderTitles } from '@app/components/Discover/constants';
import GenreCard from '@app/components/GenreCard';
import useSettings from '@app/hooks/useSettings';
import ErrorPage from '@app/pages/_error';
import type { ScriptoriumDiscoverVocabulary } from '@server/books/api/scriptorium';
import { useIntl } from 'react-intl';
import useSWR from 'swr';

const BookGenreList = () => {
  const intl = useIntl();
  const { booksEnabled } = useSettings().currentSettings;
  const { data, error } = useSWR<ScriptoriumDiscoverVocabulary>(
    booksEnabled ? '/api/v1/book/discover/vocabulary' : null
  );

  if (!booksEnabled) {
    return <ErrorPage statusCode={404} />;
  }

  if (!data && !error) {
    return <LoadingSpinner />;
  }

  if (!data) {
    return <ErrorPage statusCode={500} />;
  }

  const title = intl.formatMessage(sliderTitles.bookgenres);

  return (
    <>
      <PageTitle title={title} />
      <div className="mb-5 mt-1">
        <Header>{title}</Header>
      </div>
      <ul className="cards-horizontal">
        {data.genres.map((genre) => (
          <li key={`book-genre-${genre.key}`}>
            <GenreCard
              name={genre.label}
              image={getBookGenreImage(genre.key)}
              url={getBookGenreUrl(genre.key)}
              canExpand
            />
          </li>
        ))}
      </ul>
    </>
  );
};

export default BookGenreList;
