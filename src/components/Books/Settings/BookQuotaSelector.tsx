import defineMessages from '@app/utils/defineMessages';
import React from 'react';
import { useIntl } from 'react-intl';

const messages = defineMessages('components.Books.Settings.BookQuotaSelector', {
  requests:
    '{quotaLimit} <quotaUnits>{books} per {quotaDays} {days}</quotaUnits>',
  books: '{count, plural, one {book} other {books}}',
  days: '{count, plural, one {day} other {days}}',
  unlimited: 'Unlimited',
  limit: 'Book request limit',
  period: 'Book request limit period in days',
});

interface BookQuotaSelectorProps {
  defaultDays?: number;
  defaultLimit?: number;
  dayFieldName: string;
  limitFieldName: string;
  isDisabled?: boolean;
  onChange: (fieldName: string, value: number) => void;
}

const BookQuotaSelector = ({
  dayFieldName,
  limitFieldName,
  defaultDays = 7,
  defaultLimit = 0,
  isDisabled = false,
  onChange,
}: BookQuotaSelectorProps) => {
  const intl = useIntl();

  return (
    <div className={isDisabled ? 'opacity-50' : ''}>
      {intl.formatMessage(messages.requests, {
        quotaLimit: (
          <select
            aria-label={intl.formatMessage(messages.limit)}
            className="short inline"
            value={defaultLimit}
            onChange={(event) =>
              onChange(limitFieldName, Number(event.target.value))
            }
            disabled={isDisabled}
          >
            <option value="0">{intl.formatMessage(messages.unlimited)}</option>
            {[...Array(100)].map((_item, index) => (
              <option value={index + 1} key={`book-limit-${index + 1}`}>
                {index + 1}
              </option>
            ))}
          </select>
        ),
        quotaDays: (
          <select
            aria-label={intl.formatMessage(messages.period)}
            className="short inline"
            value={defaultDays}
            onChange={(event) =>
              onChange(dayFieldName, Number(event.target.value))
            }
            disabled={isDisabled}
          >
            <option value="0">{intl.formatMessage(messages.unlimited)}</option>
            {[...Array(100)].map((_item, index) => (
              <option value={index + 1} key={`book-days-${index + 1}`}>
                {index + 1}
              </option>
            ))}
          </select>
        ),
        books: intl.formatMessage(messages.books, { count: defaultLimit }),
        days: intl.formatMessage(messages.days, { count: defaultDays }),
        quotaUnits: (text: React.ReactNode) => (
          <span className={defaultLimit ? '' : 'hidden'}>{text}</span>
        ),
      })}
    </div>
  );
};

export default React.memo(BookQuotaSelector);
