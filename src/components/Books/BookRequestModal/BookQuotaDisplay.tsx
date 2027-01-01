import ProgressCircle from '@app/components/Common/ProgressCircle';
import defineMessages from '@app/utils/defineMessages';
import { ChevronDownIcon, ChevronUpIcon } from '@heroicons/react/24/solid';
import type { BookQuotaResponse } from '@server/books/interfaces/book';
import Link from 'next/link';
import { useState } from 'react';
import { useIntl } from 'react-intl';

const messages = defineMessages('components.Books.BookRequestModal', {
  requestsremaining:
    '{remaining, plural, =0 {No} other {<strong>#</strong>}} {remaining, plural, one {request} other {requests}} remaining',
  allowedRequests:
    'You are allowed <strong>{limit}</strong> {limit, plural, one {request} other {requests}}{days, plural, =0 {} one { every day} other { every <strong>{days}</strong> days}} for books, manga and comics combined.',
  quotaLink:
    'You can view a summary of your request limits on your <ProfileLink>profile page</ProfileLink>.',
});

interface BookQuotaDisplayProps {
  quota?: BookQuotaResponse;
}

/** Same visual as the movie and series quota display. */
const BookQuotaDisplay = ({ quota }: BookQuotaDisplayProps) => {
  const intl = useIntl();
  const [showDetails, setShowDetails] = useState(false);
  const remaining = quota?.remaining ?? 0;

  return (
    <div
      className="my-4 flex flex-col rounded-md border border-gray-700 p-4 backdrop-blur"
      onClick={() => setShowDetails((s) => !s)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          setShowDetails((s) => !s);
        }
      }}
      role="button"
      tabIndex={0}
      data-testid="book-quota"
    >
      <div className="flex items-center">
        <ProgressCircle
          className="h-8 w-8"
          progress={Math.round((remaining / (quota?.limit ?? 1)) * 100)}
          useHeatLevel
        />
        <div
          className={`flex items-end ${
            remaining <= 0 || quota?.restricted ? 'text-red-500' : ''
          }`}
        >
          <div className="ml-2 text-lg">
            {intl.formatMessage(messages.requestsremaining, {
              remaining,
              strong: (msg: React.ReactNode) => <strong>{msg}</strong>,
            })}
          </div>
        </div>
        <div className="flex flex-1 justify-end">
          {showDetails ? (
            <ChevronUpIcon className="h-6 w-6" />
          ) : (
            <ChevronDownIcon className="h-6 w-6" />
          )}
        </div>
      </div>
      {showDetails && (
        <div className="mt-4">
          <div>
            {intl.formatMessage(messages.allowedRequests, {
              limit: quota?.limit,
              days: quota?.days ?? 0,
              strong: (msg: React.ReactNode) => <strong>{msg}</strong>,
            })}
          </div>
          <div className="mt-2">
            {intl.formatMessage(messages.quotaLink, {
              ProfileLink: (msg: React.ReactNode) => (
                <Link
                  href="/profile"
                  className="text-white transition duration-300 hover:underline"
                >
                  {msg}
                </Link>
              ),
            })}
          </div>
        </div>
      )}
    </div>
  );
};

export default BookQuotaDisplay;
