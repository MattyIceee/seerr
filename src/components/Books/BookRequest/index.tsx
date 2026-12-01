import Spinner from '@app/assets/spinner.svg';
import Badge from '@app/components/Common/Badge';
import Button from '@app/components/Common/Button';
import CachedImage from '@app/components/Common/CachedImage';
import ConfirmButton from '@app/components/Common/ConfirmButton';
import StatusBadge from '@app/components/StatusBadge';
import useToasts from '@app/hooks/useToasts';
import { Permission, useUser } from '@app/hooks/useUser';
import globalMessages from '@app/i18n/globalMessages';
import defineMessages from '@app/utils/defineMessages';
import {
  ArrowPathIcon,
  CheckIcon,
  TrashIcon,
  XMarkIcon,
} from '@heroicons/react/24/solid';
import type {
  BookDetails,
  BookEditionRequest,
} from '@server/books/interfaces/book';
import { MediaRequestStatus, MediaStatus } from '@server/constants/media';
import type { MediaRequest } from '@server/entity/MediaRequest';
import type { NonFunctionProperties } from '@server/interfaces/api/common';
import axios from 'axios';
import Link from 'next/link';
import { useState } from 'react';
import { useInView } from 'react-intersection-observer';
import { useIntl } from 'react-intl';
import useSWR, { mutate } from 'swr';

const messages = defineMessages('components.Books.BookRequest', {
  failedretry: 'Something went wrong while retrying the request.',
  failedmodify: 'Something went wrong while modifying the request.',
  deleterequest: 'Delete Request',
  cancelrequest: 'Cancel Request',
  audiobook: 'Audiobook',
  ebook: 'Ebook',
  unknowntitle: 'Unknown Title',
  by: 'by {authors}',
  requestedBy: 'Requested by {user}',
});

export type BookRequestData = NonFunctionProperties<MediaRequest> & {
  editionRequests?: BookEditionRequest[];
};

const editionBadgeType = (
  editionRequest: BookEditionRequest
): 'success' | 'primary' | 'warning' | 'danger' => {
  if (
    editionRequest.status === MediaRequestStatus.DECLINED ||
    editionRequest.status === MediaRequestStatus.FAILED
  ) {
    return 'danger';
  }
  if (editionRequest.editionStatus === MediaStatus.AVAILABLE) {
    return 'success';
  }
  if (editionRequest.status === MediaRequestStatus.APPROVED) {
    return 'primary';
  }
  return 'warning';
};

const editionStatusLabel = (editionRequest: BookEditionRequest) => {
  if (editionRequest.status === MediaRequestStatus.DECLINED) {
    return globalMessages.declined;
  }
  if (editionRequest.status === MediaRequestStatus.FAILED) {
    return globalMessages.failed;
  }
  if (editionRequest.editionStatus === MediaStatus.AVAILABLE) {
    return globalMessages.available;
  }
  if (editionRequest.status === MediaRequestStatus.APPROVED) {
    return globalMessages.processing;
  }
  return globalMessages.pending;
};

/** Shared data and actions for the list item and the card. */
const useBookRequest = (
  request: BookRequestData,
  revalidateList?: () => void
) => {
  const { ref, inView } = useInView({ triggerOnce: true });
  const intl = useIntl();
  const { addToast } = useToasts();
  const [isRetrying, setRetrying] = useState(false);
  const [updatingType, setUpdatingType] = useState<
    'approve' | 'decline' | null
  >(null);
  const { data: book } = useSWR<BookDetails>(
    inView && request.media.hardcoverId
      ? `/api/v1/book/${request.media.hardcoverId}`
      : null
  );
  const { data: requestData, mutate: revalidate } = useSWR<BookRequestData>(
    `/api/v1/request/${request.id}`,
    { fallbackData: request }
  );

  const refresh = () => {
    revalidate();
    revalidateList?.();
    mutate('/api/v1/request/count');
  };

  const modifyRequest = async (type: 'approve' | 'decline') => {
    setUpdatingType(type);
    try {
      await axios.post(`/api/v1/request/${request.id}/${type}`);
      refresh();
    } catch {
      addToast(intl.formatMessage(messages.failedmodify), {
        autoDismiss: true,
        appearance: 'error',
      });
    } finally {
      setUpdatingType(null);
    }
  };

  const retryRequest = async () => {
    setRetrying(true);
    try {
      await axios.post(`/api/v1/request/${request.id}/retry`);
      refresh();
    } catch {
      addToast(intl.formatMessage(messages.failedretry), {
        autoDismiss: true,
        appearance: 'error',
      });
    } finally {
      setRetrying(false);
    }
  };

  const deleteRequest = async () => {
    await axios.delete(`/api/v1/request/${request.id}`);
    refresh();
  };

  return {
    ref,
    book,
    requestData: requestData ?? request,
    isRetrying,
    updatingType,
    modifyRequest,
    retryRequest,
    deleteRequest,
  };
};

const EditionBadges = ({ request }: { request: BookRequestData }) => {
  const intl = useIntl();

  return (
    <div className="flex flex-wrap gap-1" data-testid="book-request-editions">
      {(request.editionRequests ?? []).map((editionRequest) => (
        <Badge
          key={editionRequest.id}
          badgeType={editionBadgeType(editionRequest)}
        >
          {`${intl.formatMessage(
            editionRequest.format === 'audiobook'
              ? messages.audiobook
              : messages.ebook
          )}${
            editionRequest.hardcoverEditionId
              ? ` #${editionRequest.hardcoverEditionId}`
              : ''
          }: ${intl.formatMessage(editionStatusLabel(editionRequest))}`}
        </Badge>
      ))}
    </div>
  );
};

const RequestStatus = ({
  request,
  title,
}: {
  request: BookRequestData;
  title: string;
}) => {
  const intl = useIntl();

  if (request.status === MediaRequestStatus.DECLINED) {
    return (
      <Badge badgeType="danger">
        {intl.formatMessage(globalMessages.declined)}
      </Badge>
    );
  }

  if (request.status === MediaRequestStatus.FAILED) {
    return (
      <Badge badgeType="danger">
        {intl.formatMessage(globalMessages.failed)}
      </Badge>
    );
  }

  return <StatusBadge status={request.media.status} title={title} />;
};

const RequestActions = ({
  request,
  state,
}: {
  request: BookRequestData;
  state: ReturnType<typeof useBookRequest>;
}) => {
  const intl = useIntl();
  const { user, hasPermission } = useUser();
  const canManage = hasPermission(Permission.MANAGE_REQUESTS);

  return (
    <div className="flex w-full flex-col space-y-2">
      {request.status === MediaRequestStatus.FAILED && canManage && (
        <Button
          className="w-full"
          buttonType="primary"
          disabled={state.isRetrying}
          onClick={() => state.retryRequest()}
        >
          <ArrowPathIcon className={state.isRetrying ? 'animate-spin' : ''} />
          <span>
            {intl.formatMessage(
              state.isRetrying ? globalMessages.retrying : globalMessages.retry
            )}
          </span>
        </Button>
      )}
      {request.status === MediaRequestStatus.PENDING && canManage && (
        <div className="flex w-full flex-row space-x-2">
          <Button
            className="w-full"
            buttonType="success"
            onClick={() => state.modifyRequest('approve')}
            disabled={state.updatingType !== null}
          >
            {state.updatingType === 'approve' ? <Spinner /> : <CheckIcon />}
            <span>{intl.formatMessage(globalMessages.approve)}</span>
          </Button>
          <Button
            className="w-full"
            buttonType="danger"
            onClick={() => state.modifyRequest('decline')}
            disabled={state.updatingType !== null}
          >
            {state.updatingType === 'decline' ? <Spinner /> : <XMarkIcon />}
            <span>{intl.formatMessage(globalMessages.decline)}</span>
          </Button>
        </div>
      )}
      {request.status !== MediaRequestStatus.PENDING && canManage && (
        <ConfirmButton
          onClick={() => state.deleteRequest()}
          confirmText={intl.formatMessage(globalMessages.areyousure)}
          className="w-full"
        >
          <TrashIcon />
          <span>{intl.formatMessage(messages.deleterequest)}</span>
        </ConfirmButton>
      )}
      {request.status === MediaRequestStatus.PENDING &&
        !canManage &&
        request.requestedBy.id === user?.id && (
          <ConfirmButton
            onClick={() => state.deleteRequest()}
            confirmText={intl.formatMessage(globalMessages.areyousure)}
            className="w-full"
          >
            <XMarkIcon />
            <span>{intl.formatMessage(messages.cancelrequest)}</span>
          </ConfirmButton>
        )}
    </div>
  );
};

const Cover = ({
  book,
  hardcoverId,
}: {
  book?: BookDetails;
  hardcoverId?: number | null;
}) => (
  <Link
    href={`/book/${hardcoverId}`}
    className="relative h-auto w-12 flex-shrink-0 overflow-hidden rounded-md sm:w-16"
  >
    <CachedImage
      type="hardcover"
      src={book?.coverUrl || '/images/seerr_poster_not_found.png'}
      alt=""
      sizes="100vw"
      style={{ width: '100%', height: 'auto', objectFit: 'cover' }}
      width={600}
      height={900}
    />
  </Link>
);

const TitleBlock = ({
  book,
  hardcoverId,
}: {
  book?: BookDetails;
  hardcoverId?: number | null;
}) => {
  const intl = useIntl();

  return (
    <div className="flex min-w-0 flex-col justify-center pl-3">
      <Link
        href={`/book/${hardcoverId}`}
        className="truncate text-lg font-bold text-white hover:underline"
      >
        {book?.title ?? intl.formatMessage(messages.unknowntitle)}
      </Link>
      {book && book.authors.length > 0 && (
        <span className="truncate text-sm text-gray-300">
          {intl.formatMessage(messages.by, {
            authors: book.authors.map((author) => author.name).join(', '),
          })}
        </span>
      )}
    </div>
  );
};

interface BookRequestItemProps {
  request: BookRequestData;
  revalidateList: () => void;
}

export const BookRequestItem = ({
  request,
  revalidateList,
}: BookRequestItemProps) => {
  const state = useBookRequest(request, revalidateList);
  const { requestData, book } = state;
  const intl = useIntl();

  return (
    <div
      ref={state.ref}
      data-testid="book-request-item"
      className="relative flex w-full flex-col justify-between gap-3 overflow-hidden rounded-xl bg-gray-800 p-3 text-gray-400 shadow-md ring-1 ring-gray-700 xl:flex-row"
    >
      <div className="flex min-w-0 flex-1 items-center">
        <Cover book={book} hardcoverId={requestData.media.hardcoverId} />
        <TitleBlock book={book} hardcoverId={requestData.media.hardcoverId} />
      </div>
      <div className="flex flex-1 flex-col justify-center gap-1 text-sm">
        <div className="card-field">
          <span className="card-field-name">
            {intl.formatMessage(globalMessages.status)}
          </span>
          <RequestStatus
            request={requestData}
            title={book?.title ?? intl.formatMessage(messages.unknowntitle)}
          />
        </div>
        <EditionBadges request={requestData} />
        <span className="truncate text-xs text-gray-400">
          {intl.formatMessage(messages.requestedBy, {
            user: requestData.requestedBy.displayName,
          })}
        </span>
      </div>
      <div className="flex w-full xl:w-72 xl:items-center">
        <RequestActions request={requestData} state={state} />
      </div>
    </div>
  );
};

interface BookRequestCardProps {
  request: BookRequestData;
}

export const BookRequestCard = ({ request }: BookRequestCardProps) => {
  const state = useBookRequest(request);
  const { requestData, book } = state;
  const intl = useIntl();

  return (
    <div
      ref={state.ref}
      data-testid="book-request-card"
      className="relative flex w-72 flex-col gap-2 overflow-hidden rounded-xl bg-gray-800 p-4 text-gray-400 shadow ring-1 ring-gray-700 sm:w-96"
    >
      <div className="flex min-w-0 items-center">
        <Cover book={book} hardcoverId={requestData.media.hardcoverId} />
        <TitleBlock book={book} hardcoverId={requestData.media.hardcoverId} />
      </div>
      <div className="flex items-center text-sm">
        <span className="mr-2 font-bold">
          {intl.formatMessage(globalMessages.status)}
        </span>
        <RequestStatus
          request={requestData}
          title={book?.title ?? intl.formatMessage(messages.unknowntitle)}
        />
      </div>
      <EditionBadges request={requestData} />
      <RequestActions request={requestData} state={state} />
    </div>
  );
};
