import Tooltip from '@app/components/Common/Tooltip';
import defineMessages from '@app/utils/defineMessages';
import type { MangaSourceRating } from '@server/serials/api/scriptorium';
import { useIntl } from 'react-intl';

const messages = defineMessages('components.Serials.SourceRatings', {
  myAnimeList: 'MyAnimeList score',
  aniList: 'AniList score',
  mangaUpdates: 'MangaUpdates score',
});

/** Each site's mark: its initials on its brand colour (the sites' logo files are not bundled). */
const SITES: Record<
  string,
  { initials: string; color: string; message: keyof typeof messages }
> = {
  myAnimeList: { initials: 'MAL', color: '#2e51a2', message: 'myAnimeList' },
  aniList: { initials: 'AL', color: '#02a9ff', message: 'aniList' },
  mangaUpdates: { initials: 'MU', color: '#f68b1f', message: 'mangaUpdates' },
};

const ORDER = ['myAnimeList', 'aniList', 'mangaUpdates'];

/** The manga ratings bar (Step 5c point 4), styled like TV's: site mark and a percentage, linking to the site. */
const SourceRatings = ({ ratings }: { ratings?: MangaSourceRating[] }) => {
  const intl = useIntl();
  const shown = (ratings ?? [])
    .filter((rating) => SITES[rating.source] && rating.rating > 0)
    .sort((a, b) => ORDER.indexOf(a.source) - ORDER.indexOf(b.source));
  if (!shown.length) {
    return null;
  }
  return (
    <div className="media-ratings" data-testid="serial-ratings">
      {shown.map((rating) => {
        const site = SITES[rating.source];
        return (
          <Tooltip
            key={rating.source}
            content={intl.formatMessage(messages[site.message])}
          >
            <a
              href={rating.url}
              className="media-rating"
              target="_blank"
              rel="noreferrer"
            >
              <span
                aria-hidden="true"
                className="mr-1 inline-flex h-5 min-w-[1.5rem] items-center justify-center rounded px-1 text-[0.6rem] font-bold leading-none text-white"
                style={{ backgroundColor: site.color }}
              >
                {site.initials}
              </span>
              <span>{Math.round(rating.rating)}%</span>
            </a>
          </Tooltip>
        );
      })}
    </div>
  );
};

export default SourceRatings;
