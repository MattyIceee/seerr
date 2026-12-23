import { getRuntimeParts } from '@app/components/Books/bookInfo';
import useAudioChoices, {
  audioChoicesKey,
} from '@app/components/Books/useAudioChoices';
import Alert from '@app/components/Common/Alert';
import Modal from '@app/components/Common/Modal';
import StatusBadge from '@app/components/StatusBadge';
import useToasts from '@app/hooks/useToasts';
import { useUser } from '@app/hooks/useUser';
import globalMessages from '@app/i18n/globalMessages';
import defineMessages from '@app/utils/defineMessages';
import { Transition } from '@headlessui/react';
import type {
  BookAudioChoice,
  BookDetails,
  BookEditionRequest,
  BookQuotaResponse,
} from '@server/books/interfaces/book';
import { autoApprovesFormat } from '@server/books/lib/permissionsExt';
import axios from 'axios';
import { useState } from 'react';
import { useIntl, type IntlShape } from 'react-intl';
import useSWR, { mutate } from 'swr';
import BookQuotaDisplay from './BookQuotaDisplay';
import {
  buildRequestBody,
  getAudioOptions,
  getDefaultEdition,
  getInitialSelection,
  getOptionId,
  getRequestableFormats,
  getSelectedFormats,
  getSelectionFromEditionRequests,
  isAudioChoice,
  isEditionTaken,
  isQuotaBlocking,
  releaseOwnEditions,
  toggleEdition,
  toggleFormat,
  type BookAudioOption,
  type FormatSelection,
  type RequestFormat,
} from './requestSelection';

const messages = defineMessages('components.Books.BookRequestModal', {
  title: 'Request Book',
  audiobook: 'Audiobook',
  ebook: 'Ebook',
  chooseEditions: 'Choose editions',
  hideEditions: 'Hide editions',
  narratedBy: 'Narrated by {narrators}',
  runtime: '{hours}h {minutes}m',
  runtimeMinutes: '{minutes}m',
  pages: '{count} pages',
  language: 'Language: {language}',
  publisher: '{publisher}',
  released: 'Released {date}',
  year: '{year}',
  allTaken: 'Every edition is already requested or available.',
  requestadmin: 'This request will be approved automatically.',
  noFormats: 'You cannot request any of the formats this book is available in.',
  requestSuccess:
    '<strong>{title}</strong> requested successfully as {formats}!',
  requesterror: 'Something went wrong while submitting the request.',
  untitledEdition: 'Edition {id}',
  abridged: 'Abridged',
  editionsSelected: '{count} editions selected',
  editTitle: 'Edit Request',
  editSuccess: 'Request for <strong>{title}</strong> edited successfully!',
});

/** The name a requester recognises: title plus subtitle, falling back to the edition format or its id. */
const editionName = (
  intl: IntlShape,
  edition: BookAudioOption,
  optionId: string
): string => {
  const title =
    edition.title ??
    (!isAudioChoice(edition) ? edition.editionFormat : null) ??
    intl.formatMessage(messages.untitledEdition, { id: optionId });
  const subtitle = isAudioChoice(edition) ? edition.subtitle : null;
  return subtitle && !title.includes(subtitle)
    ? `${title}: ${subtitle}`
    : title;
};

const formatLabel = (intl: IntlShape, format: RequestFormat) =>
  intl.formatMessage(messages[format]);

const describeEdition = (
  intl: IntlShape,
  edition: BookAudioOption,
  { full }: { full: boolean }
): string => {
  const runtime = getRuntimeParts(
    !isAudioChoice(edition)
      ? edition.audioSeconds
      : typeof edition.runtimeMin === 'number'
        ? edition.runtimeMin * 60
        : edition.audioSeconds
  );
  const parts: (string | undefined)[] = [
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
    !isAudioChoice(edition) && edition.publisher
      ? intl.formatMessage(messages.publisher, {
          publisher: edition.publisher,
        })
      : undefined,
  ];

  if (full) {
    if (edition.releaseDate) {
      parts.push(
        intl.formatMessage(messages.released, {
          date: intl.formatDate(edition.releaseDate, {
            year: 'numeric',
            month: 'short',
            day: 'numeric',
            timeZone: 'UTC',
          }),
        })
      );
    }

    if (!isAudioChoice(edition) && edition.pages) {
      parts.push(
        intl.formatMessage(messages.pages, {
          count: intl.formatNumber(edition.pages),
        })
      );
    }

    if (edition.language) {
      parts.push(
        intl.formatMessage(messages.language, { language: edition.language })
      );
    }
  } else if (edition.releaseDate) {
    const year = new Date(edition.releaseDate).getUTCFullYear();

    if (Number.isFinite(year)) {
      parts.push(intl.formatMessage(messages.year, { year: String(year) }));
    }
  }

  return parts.filter(Boolean).join(', ');
};

interface FormatSectionProps {
  book: BookDetails & { audioChoices?: BookAudioChoice[] };
  format: RequestFormat;
  picked: string[];
  expanded: boolean;
  disabled: boolean;
  onToggleFormat: () => void;
  onToggleEdition: (editionId: string) => void;
  onToggleExpanded: () => void;
}

const FormatSection = ({
  book,
  format,
  picked,
  expanded,
  disabled,
  onToggleFormat,
  onToggleEdition,
  onToggleExpanded,
}: FormatSectionProps) => {
  const intl = useIntl();
  // Audiobooks are offered as Audible choices when the book has them; Hardcover editions otherwise. The list must
  // match what the selection uses, or the section shows "all taken" while its box is ticked.
  const editions: BookAudioOption[] =
    format === 'audiobook'
      ? getAudioOptions(book)
      : (book.editions[format] ?? []);
  const defaultEdition = getDefaultEdition(book, format);
  const allTaken = editions.length > 0 && editions.every(isEditionTaken);
  const pickedEditions = editions.filter((edition) =>
    picked.includes(getOptionId(edition))
  );
  // The collapsed line names what will actually be requested: the picked edition, else the default.
  const summaryEdition: BookAudioOption | undefined =
    pickedEditions[0] ?? defaultEdition;
  const checkboxId = `book-request-${format}`;

  return (
    <div
      className="mt-4 rounded-md border border-gray-700 p-4"
      data-testid={`book-request-${format}-section`}
    >
      <div className="flex items-start">
        <div className="flex h-6 items-center">
          <input
            id={checkboxId}
            type="checkbox"
            checked={picked.length > 0}
            disabled={disabled || allTaken}
            onChange={onToggleFormat}
          />
        </div>
        <div className="ml-3 min-w-0 flex-1 text-sm leading-6">
          <label htmlFor={checkboxId} className="font-medium text-white">
            {formatLabel(intl, format)}
          </label>
          <div className="text-gray-400" data-testid="book-request-summary">
            {allTaken
              ? intl.formatMessage(messages.allTaken)
              : pickedEditions.length > 1
                ? intl.formatMessage(messages.editionsSelected, {
                    count: pickedEditions.length,
                  })
                : summaryEdition
                  ? [
                      editionName(
                        intl,
                        summaryEdition,
                        getOptionId(summaryEdition)
                      ),
                      describeEdition(intl, summaryEdition, { full: false }),
                    ]
                      .filter(Boolean)
                      .join(' · ')
                  : null}
          </div>
        </div>
        {editions.length > 1 && (
          <button
            type="button"
            className="ml-2 flex-shrink-0 text-sm text-indigo-400 hover:text-indigo-300"
            onClick={onToggleExpanded}
            aria-expanded={expanded}
            data-testid={`book-request-${format}-choose`}
          >
            {intl.formatMessage(
              expanded ? messages.hideEditions : messages.chooseEditions
            )}
          </button>
        )}
      </div>
      {expanded && (
        <ul
          className="mt-3 divide-y divide-gray-700 rounded-md bg-gray-800 ring-1 ring-gray-700"
          data-testid={`book-request-${format}-editions`}
        >
          {editions.map((edition) => {
            const taken = isEditionTaken(edition);
            const optionId = getOptionId(edition);
            const id = `book-request-edition-${optionId}`;

            return (
              <li key={optionId} className="flex items-start gap-3 p-3 text-sm">
                <input
                  id={id}
                  type="checkbox"
                  className="mt-1"
                  checked={picked.includes(optionId)}
                  disabled={disabled || taken}
                  onChange={() => onToggleEdition(optionId)}
                />
                <label
                  htmlFor={id}
                  className={`min-w-0 flex-1 ${
                    taken ? 'text-gray-500' : 'text-gray-200'
                  }`}
                >
                  <div className="break-words">
                    {editionName(intl, edition, optionId)}
                    {isAudioChoice(edition) && edition.abridged && (
                      <span className="ml-2 rounded bg-yellow-600/80 px-1.5 py-0.5 text-xs font-medium text-white">
                        {intl.formatMessage(messages.abridged)}
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-gray-400">
                    {describeEdition(intl, edition, { full: true })}
                  </div>
                </label>
                {taken && (
                  <div className="flex-shrink-0">
                    <StatusBadge status={edition.status} mediaType="book" />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};

/** A pending request being edited; its editions prefill the selection. */
export interface EditableBookRequest {
  id: number;
  editionRequests?: Pick<
    BookEditionRequest,
    'format' | 'hardcoverEditionId' | 'asin'
  >[];
}

interface BookRequestModalContentProps {
  hardcoverId: number;
  editRequest?: EditableBookRequest;
  onCancel?: () => void;
  onComplete?: () => void;
  onUpdating?: (isUpdating: boolean) => void;
}

const BookRequestModalContent = ({
  hardcoverId,
  editRequest,
  onCancel,
  onComplete,
  onUpdating,
}: BookRequestModalContentProps) => {
  const intl = useIntl();
  const { addToast } = useToasts();
  const { user } = useUser();
  const [isUpdating, setIsUpdating] = useState(false);
  const [pickedSelection, setPickedSelection] =
    useState<FormatSelection | null>(null);
  const [expanded, setExpanded] = useState<Record<RequestFormat, boolean>>({
    audiobook: false,
    ebook: false,
  });
  const { data: bookDetails, error } = useSWR<BookDetails>(
    `/api/v1/book/${hardcoverId}`,
    { revalidateOnMount: true }
  );
  const { audioChoices, isLoading: audioChoicesLoading } =
    useAudioChoices(hardcoverId);
  // Wait for the choices: they decide the default selection.
  const fetchedBook =
    bookDetails && !audioChoicesLoading
      ? { ...bookDetails, audioChoices }
      : undefined;
  const initialEditSelection = editRequest
    ? getSelectionFromEditionRequests(
        editRequest.editionRequests ?? [],
        fetchedBook
      )
    : null;
  // The request's own editions are shown as free so they can be kept or changed.
  const book =
    fetchedBook && initialEditSelection
      ? releaseOwnEditions(fetchedBook, initialEditSelection)
      : fetchedBook;
  const { data: quota } = useSWR<BookQuotaResponse>('/api/v1/book/quota', {
    revalidateOnMount: true,
  });

  const formats = book && user ? getRequestableFormats(book, user) : [];
  const selection =
    pickedSelection ??
    initialEditSelection ??
    (book ? getInitialSelection(book, formats) : null);
  const selectedFormats = selection ? getSelectedFormats(selection) : [];
  // Editing keeps the request, so it never needs new quota.
  const quotaBlocked =
    book && !editRequest ? isQuotaBlocking(quota, book, user?.id) : false;
  const autoApprove =
    !!user &&
    selectedFormats.length > 0 &&
    selectedFormats.every((format) => autoApprovesFormat(user, format));

  const updating = (value: boolean) => {
    setIsUpdating(value);
    onUpdating?.(value);
  };

  const sendRequest = async () => {
    if (!book || !selection) {
      return;
    }

    updating(true);

    try {
      const body = buildRequestBody(hardcoverId, selection, book);

      if (editRequest) {
        await axios.put(`/api/v1/book/request/${editRequest.id}`, body);
      } else {
        await axios.post('/api/v1/book/request', body);
      }

      mutate(`/api/v1/book/${hardcoverId}`);
      mutate(audioChoicesKey(hardcoverId));
      mutate('/api/v1/book/quota');
      mutate('/api/v1/request?filter=all&take=10&sort=modified&skip=0');
      mutate('/api/v1/request/count');

      addToast(
        <span>
          {intl.formatMessage(
            editRequest ? messages.editSuccess : messages.requestSuccess,
            {
              title: book.title,
              formats: intl.formatList(
                selectedFormats.map((format) => formatLabel(intl, format)),
                { type: 'conjunction' }
              ),
              strong: (msg: React.ReactNode) => <strong>{msg}</strong>,
            }
          )}
        </span>,
        { appearance: 'success', autoDismiss: true }
      );
      onComplete?.();
    } catch (e) {
      const serverMessage = axios.isAxiosError(e)
        ? (e.response?.data as { message?: string } | undefined)?.message
        : undefined;

      addToast(serverMessage || intl.formatMessage(messages.requesterror), {
        appearance: 'error',
        autoDismiss: true,
      });
    } finally {
      updating(false);
    }
  };

  return (
    <Modal
      loading={(!book && !error) || !quota || !user}
      backgroundClickable
      onCancel={onCancel}
      onOk={sendRequest}
      okDisabled={isUpdating || selectedFormats.length === 0 || quotaBlocked}
      title={intl.formatMessage(
        editRequest ? messages.editTitle : messages.title
      )}
      subTitle={book?.title}
      okText={
        isUpdating
          ? intl.formatMessage(globalMessages.requesting)
          : intl.formatMessage(
              editRequest ? globalMessages.edit : globalMessages.request
            )
      }
      okButtonType="primary"
    >
      {book && selection && (
        <>
          {autoApprove && !quotaBlocked && !editRequest && (
            <div className="mt-6">
              <Alert
                title={intl.formatMessage(messages.requestadmin)}
                type="info"
              />
            </div>
          )}
          {formats.length === 0 && (
            <div className="mt-6">
              <Alert
                title={intl.formatMessage(messages.noFormats)}
                type="warning"
              />
            </div>
          )}
          {formats.map((format) => (
            <FormatSection
              key={format}
              book={book}
              format={format}
              picked={selection[format]}
              expanded={expanded[format]}
              disabled={isUpdating}
              onToggleFormat={() =>
                setPickedSelection(toggleFormat(selection, book, format))
              }
              onToggleEdition={(editionId) =>
                setPickedSelection(toggleEdition(selection, format, editionId))
              }
              onToggleExpanded={() =>
                setExpanded((current) => ({
                  ...current,
                  [format]: !current[format],
                }))
              }
            />
          ))}
          {(quota?.limit ?? 0) > 0 && !editRequest && (
            <BookQuotaDisplay quota={quota} />
          )}
        </>
      )}
    </Modal>
  );
};

interface BookRequestModalProps extends BookRequestModalContentProps {
  show: boolean;
}

const BookRequestModal = ({ show, ...props }: BookRequestModalProps) => (
  <Transition
    as="div"
    enter="transition-opacity duration-300"
    enterFrom="opacity-0"
    enterTo="opacity-100"
    leave="transition-opacity duration-300"
    leaveFrom="opacity-100"
    leaveTo="opacity-0"
    show={show}
  >
    <BookRequestModalContent {...props} />
  </Transition>
);

export default BookRequestModal;
