import CachedImage from '@app/components/Common/CachedImage';
import {
  cardHref,
  cardImage,
  cardSubtitle,
  cardYear,
  type SerialCardItem,
} from '@app/components/Serials/serials';
import defineMessages from '@app/utils/defineMessages';
import Link from 'next/link';
import { useIntl } from 'react-intl';

const messages = defineMessages('components.Serials.SerialCard', {
  manga: 'Manga',
  manhwa: 'Manhwa',
  manhua: 'Manhua',
  novel: 'Light Novel',
  comic: 'Comic',
  newIssue: 'New: #{number}',
});

interface SerialCardProps {
  item: SerialCardItem;
  canExpand?: boolean;
  /** A short marker under the title, e.g. a collection's "Main story". */
  note?: string;
}

const badge = (item: SerialCardItem) =>
  item.mediaType === 'comic'
    ? messages.comic
    : (messages[item.format as keyof typeof messages] ?? messages.manga);

/** A poster card for a manga or comic series (fork); browse only, no requests yet. */
const SerialCard = ({ item, canExpand = false, note }: SerialCardProps) => {
  const intl = useIntl();
  const image = cardImage(item);
  const title = item.mediaType === 'manga' ? item.title : item.displayName;
  const year = cardYear(item);
  const newest =
    item.mediaType === 'comic' ? item.newIssues?.at(-1)?.number : undefined;

  return (
    <div
      className={canExpand ? 'w-full' : 'w-36 sm:w-36 md:w-44'}
      data-testid="serial-card"
    >
      <Link
        href={cardHref(item)}
        className="group relative block transform-gpu overflow-hidden rounded-xl bg-gray-800 shadow ring-1 ring-gray-700 transition duration-300 hover:scale-105 hover:shadow-lg hover:ring-gray-500"
        style={{ paddingBottom: '150%' }}
      >
        <CachedImage
          type="serial"
          className="absolute inset-0 h-full w-full"
          alt=""
          src={image || '/images/seerr_poster_not_found_logo_top.png'}
          style={{ width: '100%', height: '100%', objectFit: 'cover' }}
          fill
        />
        <div className="absolute left-0 right-0 flex items-center justify-between p-2">
          <div className="pointer-events-none z-40 self-start rounded-full border border-emerald-500 bg-gradient-to-br from-emerald-500/80 to-teal-600/80 shadow-md">
            <div className="flex h-4 items-center px-2 py-2 text-center text-xs font-medium uppercase tracking-wider text-white sm:h-5">
              {intl.formatMessage(badge(item))}
            </div>
          </div>
        </div>
        <div
          className={`absolute inset-0 flex items-end transition-opacity ${
            image ? 'opacity-0 group-hover:opacity-100' : 'opacity-100'
          }`}
          style={{
            background:
              'linear-gradient(180deg, rgba(45, 55, 72, 0.4) 0%, rgba(45, 55, 72, 0.9) 100%)',
          }}
        >
          <div className="px-2 pb-2 text-white">
            {year != null && <div className="text-sm font-medium">{year}</div>}
            <h1
              className="whitespace-normal text-xl font-bold leading-tight"
              style={{
                WebkitLineClamp: 3,
                display: '-webkit-box',
                overflow: 'hidden',
                WebkitBoxOrient: 'vertical',
                wordBreak: 'break-word',
              }}
              data-testid="serial-card-title"
            >
              {title}
            </h1>
            <div className="truncate text-xs">{cardSubtitle(item)}</div>
            {note && (
              <div
                className="mt-1 text-xs font-semibold text-emerald-300"
                data-testid="serial-card-note"
              >
                {note}
              </div>
            )}
            {newest && (
              <div className="mt-1 text-xs font-semibold text-emerald-300">
                {intl.formatMessage(messages.newIssue, { number: newest })}
              </div>
            )}
          </div>
        </div>
      </Link>
    </div>
  );
};

export default SerialCard;
