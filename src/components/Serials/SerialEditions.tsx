import Badge from '@app/components/Common/Badge';
import LoadingSpinner from '@app/components/Common/LoadingSpinner';
import {
  contentsLabel,
  editionStatus,
  fromComicEdition,
  fromMangaEdition,
  groupEditions,
  type EditionItem,
} from '@app/components/Serials/editions';
import globalMessages from '@app/i18n/globalMessages';
import defineMessages from '@app/utils/defineMessages';
import {
  Disclosure,
  DisclosureButton,
  DisclosurePanel,
} from '@headlessui/react';
import { ChevronDownIcon } from '@heroicons/react/24/outline';
import { MediaRequestStatus } from '@server/constants/media';
import type {
  ComicEditionList,
  EditionKind,
  MangaEditionList,
  MangaEditionVolumes,
} from '@server/serials/api/scriptorium';
import type { SerialRequestInfo } from '@server/serials/lib/mediaInfo';
import { useIntl } from 'react-intl';
import useSWR from 'swr';

const messages = defineMessages('components.Serials.SerialEditions', {
  editions: 'Editions',
  standard: 'Standard',
  colour: 'Colour',
  omnibus: 'Omnibus',
  kanzenban: 'Kanzenban',
  deluxe: 'Deluxe',
  definitive: 'Definitive',
  new_edition: 'New Edition',
  box_set: 'Box Set',
  tpb: 'Trade Paperback',
  hardcover: 'Hardcover',
  compendium: 'Compendium',
  volumeCount: '{count, plural, one {# volume} other {# volumes}}',
  collects: 'Collects {label}',
  contentsUnknown: 'Contents unknown',
  volumeNumber: 'Vol. {number}',
  noVolumes: 'No volume list yet.',
  volumesUnavailable: 'The volume list is not available right now.',
  incomplete: 'Some editions may be missing from this list.',
  sourceGcd: 'GCD',
  sourceMetron: 'Metron',
});

/** An edition kind's label ("Trade Paperback", "Box Set"). */
export const useEditionKindLabel = () => {
  const intl = useIntl();
  return (kind: EditionKind) =>
    messages[kind] ? intl.formatMessage(messages[kind]) : kind;
};

export interface SerialEditionsData {
  editions: EditionItem[];
  /** Comics: false when the source may be missing trades (Metron only). */
  complete: boolean;
}

/**
 * A series' collected editions (catalog plan §7), shared by the Editions section and the request modal (one SWR key,
 * one fetch). Empty while loading, when scriptorium has none, or when the call fails.
 */
export const useSerialEditions = (
  type: 'manga' | 'comic',
  seriesId: number | null,
  enabled = true
): SerialEditionsData => {
  const { data } = useSWR<ComicEditionList | MangaEditionList>(
    enabled && seriesId
      ? `/api/v1/${type === 'manga' ? 'manga' : 'comics'}/series/${seriesId}/editions`
      : null
  );
  if (!data || !seriesId) {
    return { editions: [], complete: true };
  }
  if ('cvId' in data) {
    return {
      editions: data.editions.map(fromComicEdition),
      complete: data.complete || data.source !== 'metron',
    };
  }
  return {
    editions: data.editions.map((edition) =>
      fromMangaEdition(seriesId, edition)
    ),
    complete: true,
  };
};

/** An edition's request status, as the request modal's badges show it. */
export const EditionStatusBadge = ({
  status,
}: {
  status?: MediaRequestStatus;
}) => {
  const intl = useIntl();
  switch (status) {
    case MediaRequestStatus.PENDING:
      return (
        <Badge badgeType="warning">
          {intl.formatMessage(globalMessages.pending)}
        </Badge>
      );
    case MediaRequestStatus.APPROVED:
      return (
        <Badge badgeType="primary">
          {intl.formatMessage(globalMessages.requested)}
        </Badge>
      );
    case MediaRequestStatus.COMPLETED:
      return (
        <Badge badgeType="success">
          {intl.formatMessage(globalMessages.available)}
        </Badge>
      );
    default:
      return null;
  }
};

const rowClass =
  'flex items-baseline justify-between px-4 py-2 text-sm text-gray-200';

/** A comic edition's volumes: number, title, and what it reprints (or that it isn't known). */
const ComicVolumeList = ({ edition }: { edition: EditionItem }) => {
  const intl = useIntl();
  const volumes = edition.volumes ?? [];
  if (volumes.length === 0) {
    return (
      <div className={`${rowClass} text-gray-400`}>
        {intl.formatMessage(messages.noVolumes)}
      </div>
    );
  }
  return (
    <ul className="divide-y divide-gray-700" data-testid="edition-volumes">
      {volumes.map((volume, index) => {
        const contents = contentsLabel(volume);
        return (
          <li key={`${volume.number}-${index}`} className={rowClass}>
            <span className="min-w-0 truncate">
              <span className="font-semibold text-white">
                {intl.formatMessage(messages.volumeNumber, {
                  number: volume.number,
                })}
              </span>
              {volume.title && (
                <span className="ml-2 text-gray-300">{volume.title}</span>
              )}
            </span>
            <span
              className={`ml-2 shrink-0 text-right text-xs ${
                contents ? 'text-gray-400' : 'italic text-gray-500'
              }`}
            >
              {contents ?? intl.formatMessage(messages.contentsUnknown)}
            </span>
          </li>
        );
      })}
    </ul>
  );
};

/** A manga edition's books, loaded when the edition is opened. */
const MangaVolumeList = ({ url }: { url: string }) => {
  const intl = useIntl();
  const { data, error } = useSWR<MangaEditionVolumes>(url);
  if (error) {
    return (
      <div className={`${rowClass} text-gray-400`}>
        {intl.formatMessage(messages.volumesUnavailable)}
      </div>
    );
  }
  if (!data) {
    return <LoadingSpinner />;
  }
  if (data.volumes.length === 0) {
    return (
      <div className={`${rowClass} text-gray-400`}>
        {intl.formatMessage(messages.noVolumes)}
      </div>
    );
  }
  return (
    <ul className="divide-y divide-gray-700" data-testid="edition-volumes">
      {data.volumes.map((book, index) => (
        <li key={`${book.number}-${index}`} className={rowClass}>
          <span className="min-w-0 truncate">
            <span className="font-semibold text-white">
              {intl.formatMessage(messages.volumeNumber, {
                number: book.number,
              })}
            </span>
            {book.subtitle && (
              <span className="ml-2 text-gray-300">{book.subtitle}</span>
            )}
          </span>
          {book.releaseDate && (
            <span className="ml-2 shrink-0 text-xs text-gray-400">
              {book.releaseDate}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
};

/** One edition, opened like a TV season: its facts, its request status, its volumes. */
const EditionRow = ({
  edition,
  status,
}: {
  edition: EditionItem;
  status?: MediaRequestStatus;
}) => {
  const intl = useIntl();
  const facts = [
    edition.publisher,
    edition.year != null ? String(edition.year) : null,
    edition.collectsLabel
      ? intl.formatMessage(messages.collects, { label: edition.collectsLabel })
      : null,
    edition.note,
    edition.source === 'gcd'
      ? intl.formatMessage(messages.sourceGcd)
      : edition.source === 'metron'
        ? intl.formatMessage(messages.sourceMetron)
        : null,
  ].filter(Boolean);
  return (
    <Disclosure>
      {({ open }) => (
        <>
          <DisclosureButton
            className={`mt-2 flex w-full items-center justify-between space-x-2 border-gray-700 bg-gray-800 px-4 py-2 text-left text-gray-200 ${
              open
                ? 'rounded-t-md border-l border-r border-t'
                : 'rounded-md border'
            }`}
          >
            <div className="min-w-0 flex-1">
              <div className="flex items-center space-x-2">
                <span className="truncate font-semibold text-white">
                  {edition.name}
                </span>
                {edition.unitCount != null && (
                  <Badge badgeType="dark">
                    {intl.formatMessage(messages.volumeCount, {
                      count: edition.unitCount,
                    })}
                  </Badge>
                )}
              </div>
              {facts.length > 0 && (
                <div className="truncate text-xs text-gray-400">
                  {facts.join(' · ')}
                </div>
              )}
            </div>
            <EditionStatusBadge status={status} />
            <ChevronDownIcon
              className={`h-5 w-5 flex-shrink-0 text-gray-400 transition-transform ${
                open ? 'rotate-180' : ''
              }`}
            />
          </DisclosureButton>
          <DisclosurePanel className="w-full rounded-b-md border-b border-l border-r border-gray-700">
            {edition.volumesUrl ? (
              <MangaVolumeList url={edition.volumesUrl} />
            ) : (
              <ComicVolumeList edition={edition} />
            )}
          </DisclosurePanel>
        </>
      )}
    </Disclosure>
  );
};

/**
 * The series page's Editions section (catalog plan §7): editions grouped by kind, each with its request status;
 * hidden when there are none. Requesting happens in the request modal's edition picker.
 */
const SerialEditions = ({
  editions,
  complete,
  requests,
}: SerialEditionsData & { requests?: SerialRequestInfo[] }) => {
  const intl = useIntl();
  const kindLabel = useEditionKindLabel();
  if (editions.length === 0) {
    return null;
  }
  return (
    <div className="mt-8" data-testid="serial-editions">
      <h2>{intl.formatMessage(messages.editions)}</h2>
      {groupEditions(editions).map((group) => (
        <div key={group.kind} className="mt-4">
          <div className="text-sm font-semibold uppercase tracking-wider text-gray-400">
            {kindLabel(group.kind)}{' '}
            <span className="text-gray-500">({group.editions.length})</span>
          </div>
          {group.editions.map((edition) => (
            <EditionRow
              key={edition.sourceId}
              edition={edition}
              status={
                edition.kind === 'standard'
                  ? undefined
                  : editionStatus(requests, edition.sourceId)
              }
            />
          ))}
        </div>
      ))}
      {!complete && (
        <div className="mt-2 text-xs text-gray-500">
          {intl.formatMessage(messages.incomplete)}
        </div>
      )}
    </div>
  );
};

export default SerialEditions;
