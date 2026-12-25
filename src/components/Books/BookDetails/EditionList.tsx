import {
  getOptionId,
  isAudioChoice,
  type EditionSource,
} from '@app/components/Books/BookRequestModal/requestSelection';
import {
  getEditionPreviews,
  getFormatStatus,
  getRuntimeParts,
  isPreferredEdition,
} from '@app/components/Books/bookInfo';
import Badge from '@app/components/Common/Badge';
import StatusBadge from '@app/components/StatusBadge';
import defineMessages from '@app/utils/defineMessages';
import { BookOpenIcon, SpeakerWaveIcon } from '@heroicons/react/24/outline';
import { useState } from 'react';
import { useIntl } from 'react-intl';

const messages = defineMessages('components.Books.BookDetails', {
  editions: 'Editions',
  audiobook: 'Audiobook',
  ebook: 'Ebook',
  physical: 'Physical',
  unknown: 'Other',
  preferred: 'Preferred',
  narratedBy: 'Narrated by {narrators}',
  runtime: '{hours}h {minutes}m',
  runtimeMinutes: '{minutes}m',
  pages: '{count} pages',
  publisher: 'Publisher: {publisher}',
  released: 'Released {date}',
  noEditions: 'No audiobook or ebook editions available.',
  showMore: 'Show {count, number} more',
  showLess: 'Show less',
  notRequested: 'Not requested',
});

interface EditionListProps {
  book: EditionSource;
  /** Holds the audiobook rows back so they do not swap once Audible answers. */
  audiobooksLoading: boolean;
}

const EditionList = ({ book, audiobooksLoading }: EditionListProps) => {
  const intl = useIntl();
  const [expanded, setExpanded] = useState<string[]>([]);
  const groups = getEditionPreviews(book);

  const toggleExpanded = (format: string) =>
    setExpanded((current) =>
      current.includes(format)
        ? current.filter((item) => item !== format)
        : [...current, format]
    );

  const formatLabel = (format: string) =>
    format in messages
      ? intl.formatMessage(messages[format as keyof typeof messages])
      : format;

  return (
    <div data-testid="book-editions">
      <h2>{intl.formatMessage(messages.editions)}</h2>
      {groups.length === 0 && <p>{intl.formatMessage(messages.noEditions)}</p>}
      {groups.map((group) => {
        const groupStatus = getFormatStatus(group.editions);
        const isExpanded = expanded.includes(group.format);
        const editions = isExpanded
          ? [...group.preview, ...group.more]
          : group.preview;

        return (
          <div
            key={group.format}
            className="mb-4"
            data-testid={`book-editions-${group.format}`}
          >
            <div className="mb-2 flex items-center gap-2 text-gray-100">
              {group.format === 'audiobook' ? (
                <SpeakerWaveIcon className="h-5 w-5" />
              ) : (
                <BookOpenIcon className="h-5 w-5" />
              )}
              <span className="font-semibold">{formatLabel(group.format)}</span>
              <StatusBadge status={groupStatus} mediaType="book" />
            </div>
            {group.format === 'audiobook' && audiobooksLoading ? (
              <div className="h-16 animate-pulse rounded-lg bg-gray-800 ring-1 ring-gray-700" />
            ) : (
              <ul className="divide-y divide-gray-700 overflow-hidden rounded-lg bg-gray-800 ring-1 ring-gray-700">
                {editions.map((edition) => {
                  const hardcoverEdition = isAudioChoice(edition)
                    ? undefined
                    : edition;
                  const runtime = getRuntimeParts(edition.audioSeconds);
                  const details = [
                    edition.narrators.length > 0
                      ? intl.formatMessage(messages.narratedBy, {
                          narrators: edition.narrators.join(', '),
                        })
                      : undefined,
                    runtime
                      ? runtime.hours > 0
                        ? intl.formatMessage(messages.runtime, runtime)
                        : intl.formatMessage(messages.runtimeMinutes, {
                            minutes: runtime.minutes,
                          })
                      : undefined,
                    hardcoverEdition?.pages
                      ? intl.formatMessage(messages.pages, {
                          count: intl.formatNumber(hardcoverEdition.pages),
                        })
                      : undefined,
                    hardcoverEdition?.publisher
                      ? intl.formatMessage(messages.publisher, {
                          publisher: hardcoverEdition.publisher,
                        })
                      : undefined,
                    edition.releaseDate
                      ? intl.formatMessage(messages.released, {
                          date: intl.formatDate(edition.releaseDate, {
                            year: 'numeric',
                            month: 'long',
                            day: 'numeric',
                            timeZone: 'UTC',
                          }),
                        })
                      : undefined,
                  ].filter(Boolean);

                  return (
                    <li
                      key={getOptionId(edition)}
                      className="flex flex-col gap-1 p-3 text-sm text-gray-300 sm:flex-row sm:items-center sm:justify-between"
                      data-testid="book-edition"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-gray-100">
                          <span className="truncate">
                            {edition.title ??
                              hardcoverEdition?.editionFormat ??
                              ''}
                          </span>
                          {hardcoverEdition &&
                            isPreferredEdition(book, hardcoverEdition) && (
                              <Badge badgeType="primary">
                                {intl.formatMessage(messages.preferred)}
                              </Badge>
                            )}
                        </div>
                        <div className="text-xs text-gray-400">
                          {details.join(' | ')}
                        </div>
                      </div>
                      <div className="flex-shrink-0">
                        {edition.status !== undefined ? (
                          <StatusBadge
                            status={edition.status}
                            mediaType="book"
                          />
                        ) : (
                          <span className="text-xs text-gray-500">
                            {intl.formatMessage(messages.notRequested)}
                          </span>
                        )}
                      </div>
                    </li>
                  );
                })}
                {group.more.length > 0 && (
                  <li>
                    <button
                      type="button"
                      className="w-full p-3 text-center text-sm font-medium text-gray-300 transition hover:bg-gray-700 hover:text-white"
                      aria-expanded={isExpanded}
                      onClick={() => toggleExpanded(group.format)}
                      data-testid={`book-editions-more-${group.format}`}
                    >
                      {isExpanded
                        ? intl.formatMessage(messages.showLess)
                        : intl.formatMessage(messages.showMore, {
                            count: group.more.length,
                          })}
                    </button>
                  </li>
                )}
              </ul>
            )}
          </div>
        );
      })}
    </div>
  );
};

export default EditionList;
