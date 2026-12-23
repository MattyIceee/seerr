import { getRequestedFormats } from '@app/components/Books/BookRequest/requestStatus';
import Badge from '@app/components/Common/Badge';
import defineMessages from '@app/utils/defineMessages';
import type { BookEditionRequest } from '@server/books/interfaces/book';
import { useIntl } from 'react-intl';

const messages = defineMessages('components.Books.BookRequestFormats', {
  formats: '{formatCount, plural, one {Format} other {Formats}}',
  audiobook: 'Audiobook',
  ebook: 'Ebook',
});

interface BookRequestFormatsProps {
  editionRequests?: BookEditionRequest[];
}

/** The formats a book request asks for, laid out like a request's seasons. */
const BookRequestFormats = ({ editionRequests }: BookRequestFormatsProps) => {
  const intl = useIntl();
  const formats = getRequestedFormats(editionRequests);

  if (formats.length === 0) {
    return null;
  }

  return (
    <div
      className="mt-2 flex flex-col text-sm"
      data-testid="book-request-formats"
    >
      <div className="mb-1 font-medium">
        {intl.formatMessage(messages.formats, { formatCount: formats.length })}
      </div>
      <div>
        {formats.map((format) => (
          <span key={format} className="mb-1 mr-2 inline-block">
            <Badge>{intl.formatMessage(messages[format])}</Badge>
          </span>
        ))}
      </div>
    </div>
  );
};

export default BookRequestFormats;
