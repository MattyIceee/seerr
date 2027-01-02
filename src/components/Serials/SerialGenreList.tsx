import Header from '@app/components/Common/Header';
import LoadingSpinner from '@app/components/Common/LoadingSpinner';
import PageTitle from '@app/components/Common/PageTitle';
import { sliderTitles } from '@app/components/Discover/constants';
import GenreCard from '@app/components/GenreCard';
import { serialBase, type SerialMedia } from '@app/components/Serials/serials';
import { serialGenreCards } from '@app/components/Serials/serialSliders';
import useSettings from '@app/hooks/useSettings';
import ErrorPage from '@app/pages/_error';
import type { ComicGenre, MangaGenre } from '@server/serials/api/scriptorium';
import { useIntl } from 'react-intl';
import useSWR from 'swr';

/** `/discover/manga/genres` and `/discover/comics/genres` (fork): every genre card, like the Books genre page. */
const SerialGenreList = ({ media }: { media: SerialMedia }) => {
  const intl = useIntl();
  const settings = useSettings();
  const enabled =
    media === 'manga'
      ? settings.currentSettings.mangaEnabled
      : settings.currentSettings.comicsEnabled;
  const { data, error } = useSWR<(MangaGenre | ComicGenre)[]>(
    enabled ? `${serialBase(media)}/genres` : null
  );

  if (!enabled) {
    return <ErrorPage statusCode={404} />;
  }

  if (!data && !error) {
    return <LoadingSpinner />;
  }

  if (!data) {
    return <ErrorPage statusCode={500} />;
  }

  const title = intl.formatMessage(
    media === 'manga' ? sliderTitles.mangagenres : sliderTitles.comicgenres
  );

  return (
    <>
      <PageTitle title={title} />
      <div className="mb-5 mt-1">
        <Header>{title}</Header>
      </div>
      <ul className="cards-horizontal">
        {serialGenreCards(media, data).map((genre) => (
          <li key={`${media}-genre-${genre.id}`}>
            <GenreCard
              name={genre.name}
              image={genre.image}
              imageType="serial"
              url={genre.url}
              canExpand
            />
          </li>
        ))}
      </ul>
    </>
  );
};

export default SerialGenreList;
