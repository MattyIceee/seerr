import {
  getFormatStatus,
  getRuntimeParts,
  groupEditions,
  isPreferredEdition,
} from '@app/components/Books/bookInfo';
import Badge from '@app/components/Common/Badge';
import StatusBadge from '@app/components/StatusBadge';
import defineMessages from '@app/utils/defineMessages';
import { BookOpenIcon, SpeakerWaveIcon } from '@heroicons/react/24/outline';
import type { BookDetails } from '@server/books/interfaces/book';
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
  noEditions: 'No editions available.',
  notRequested: 'Not requested',
});

interface EditionListProps {
  book: Pick<BookDetails, 'editions' | 'preferredEditions'>;
}

const EditionList = ({ book }: EditionListProps) => {
  const intl = useIntl();
  const groups = groupEditions(book);

  const formatLabel = (format: string) =>
    format in messages
      ? intl.formatMessage(messages[format as keyof typeof messages])
      : format;

  return (
    <div data-testid="book-editions">
      <h2>{intl.formatMessage(messages.editions)}</h2>
      {groups.length === 0 && (
        <p>{intl.formatMessage(messages.noEditions)}</p>
      )}
      {groups.map((group) => {
        const groupStatus = getFormatStatus(group.editions);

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
              <span className="font-semibold">
                {formatLabel(group.format)}
              </span>
              <StatusBadge status={groupStatus} mediaType="book" />
            </div>
            <ul className="divide-y divide-gray-700 overflow-hidden rounded-lg bg-gray-800 ring-1 ring-gray-700">
              {group.editions.map((edition) => {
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
                  edition.pages
                    ? intl.formatMessage(messages.pages, {
                        count: intl.formatNumber(edition.pages),
                      })
                    : undefined,
                  edition.publisher
                    ? intl.formatMessage(messages.publisher, {
                        publisher: edition.publisher,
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
                    key={edition.id}
                    className="flex flex-col gap-1 p-3 text-sm text-gray-300 sm:flex-row sm:items-center sm:justify-between"
                    data-testid="book-edition"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-gray-100">
                        <span className="truncate">
                          {edition.title ?? edition.editionFormat ?? ''}
                        </span>
                        {isPreferredEdition(book, edition) && (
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
            </ul>
          </div>
        );
      })}
    </div>
  );
};

export default EditionList;
