import Spinner from '@app/assets/spinner.svg';
import {
  getBookRequestStatus,
  getRequestedFormats,
} from '@app/components/Books/BookRequest/requestStatus';
import BookRequestModal from '@app/components/Books/BookRequestModal';
import Badge from '@app/components/Common/Badge';
import Button from '@app/components/Common/Button';
import CachedImage from '@app/components/Common/CachedImage';
import ConfirmButton from '@app/components/Common/ConfirmButton';
import Tooltip from '@app/components/Common/Tooltip';
import StatusBadge from '@app/components/StatusBadge';
import useToasts from '@app/hooks/useToasts';
import { Permission, useUser } from '@app/hooks/useUser';
import globalMessages from '@app/i18n/globalMessages';
import defineMessages from '@app/utils/defineMessages';
import {
  getRequestDownloadStatus,
  refreshIntervalHelper,
} from '@app/utils/refreshIntervalHelper';
import { BookOpenIcon, SpeakerWaveIcon } from '@heroicons/react/24/outline';
import {
  ArrowPathIcon,
  CheckIcon,
  PencilIcon,
  TrashIcon,
  XMarkIcon,
} from '@heroicons/react/24/solid';
import type {
  BookDetails,
  BookEditionRequest,
} from '@server/books/interfaces/book';
import { MediaRequestStatus } from '@server/constants/media';
import type { MediaRequest } from '@server/entity/MediaRequest';
import type { NonFunctionProperties } from '@server/interfaces/api/common';
import axios from 'axios';
import Link from 'next/link';
import { useState } from 'react';
import { useInView } from 'react-intersection-observer';
import { FormattedRelativeTime, useIntl } from 'react-intl';
import useSWR, { mutate } from 'swr';

const messages = defineMessages('components.Books.BookRequest', {
  failedretry: 'Something went wrong while retrying the request.',
  failedmodify: 'Something went wrong while modifying the request.',
  approverequest: 'Approve Request',
  declinerequest: 'Decline Request',
  deleterequest: 'Delete Request',
  cancelrequest: 'Cancel Request',
  editrequest: 'Edit Request',
  mediaerror: 'Book Not Found',
  audiobook: 'Audiobook',
  ebook: 'Ebook',
  format: 'Format',
  unknowntitle: 'Unknown Title',
  requested: 'Requested',
  requesteddate: 'Requested',
  modified: 'Modified',
  modifieduserdate: '{date} by {user}',
});

export type BookRequestData = NonFunctionProperties<MediaRequest> & {
  editionRequests?: BookEditionRequest[];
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
  const [showEditModal, setShowEditModal] = useState(false);
  const [updatingType, setUpdatingType] = useState<
    'approve' | 'decline' | null
  >(null);
  const { data: book, error } = useSWR<BookDetails>(
    inView && request.media.hardcoverId
      ? `/api/v1/book/${request.media.hardcoverId}`
      : null
  );
  const { data: requestData, mutate: revalidate } = useSWR<BookRequestData>(
    `/api/v1/request/${request.id}`,
    {
      fallbackData: request,
      refreshInterval: refreshIntervalHelper(
        {
          downloadStatus: request.media.downloadStatus,
          downloadStatus4k: request.media.downloadStatus4k,
        },
        15000
      ),
    }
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
    error,
    requestData: requestData ?? request,
    refresh,
    isRetrying,
    updatingType,
    showEditModal,
    setShowEditModal,
    modifyRequest,
    retryRequest,
    deleteRequest,
  };
};

type BookRequestState = ReturnType<typeof useBookRequest>;

const EditModal = ({
  state,
  request,
}: {
  state: BookRequestState;
  request: BookRequestData;
}) => (
  <BookRequestModal
    show={state.showEditModal}
    hardcoverId={request.media.hardcoverId ?? 0}
    editRequest={request}
    onCancel={() => state.setShowEditModal(false)}
    onComplete={() => {
      state.refresh();
      state.setShowEditModal(false);
    }}
  />
);

const RequestCardPlaceholder = () => (
  <div className="relative w-72 animate-pulse rounded-xl bg-gray-700 p-4 sm:w-96">
    <div className="w-20 sm:w-28">
      <div className="w-full" style={{ paddingBottom: '150%' }} />
    </div>
  </div>
);

const FormatRow = ({
  request,
  className,
  nameClassName,
  listClassName,
}: {
  request: BookRequestData;
  className: string;
  nameClassName: string;
  listClassName: string;
}) => {
  const intl = useIntl();
  const formats = getRequestedFormats(request.editionRequests);

  if (formats.length === 0) {
    return null;
  }

  return (
    <div className={className} data-testid="book-request-formats">
      <span className={nameClassName}>
        {intl.formatMessage(messages.format)}
      </span>
      <div className={listClassName}>
        {formats.map((format) => {
          const label = intl.formatMessage(
            format === 'audiobook' ? messages.audiobook : messages.ebook
          );
          const Icon = format === 'audiobook' ? SpeakerWaveIcon : BookOpenIcon;

          return (
            <span key={format} className="mr-2" data-format={format}>
              <Tooltip content={label}>
                {/* Same round shape as the season-number badges on series requests. */}
                <Badge className="h-5 w-5 items-center justify-center !px-0">
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="sr-only">{label}</span>
                </Badge>
              </Tooltip>
            </span>
          );
        })}
      </div>
    </div>
  );
};

const RequestStatusBadge = ({
  request,
  title,
}: {
  request: BookRequestData;
  title: string;
}) => {
  const intl = useIntl();
  const view = getBookRequestStatus(request);
  const downloadStatus = getRequestDownloadStatus(
    request.media.downloadStatus,
    []
  );

  if (view.kind === 'declined' || view.kind === 'failed') {
    return (
      <Badge badgeType="danger">
        {intl.formatMessage(
          view.kind === 'declined'
            ? globalMessages.declined
            : globalMessages.failed
        )}
      </Badge>
    );
  }

  return (
    <StatusBadge
      status={view.status}
      downloadItem={downloadStatus}
      title={title}
      inProgress={downloadStatus.length > 0}
      mediaType="book"
    />
  );
};

const Requester = ({
  user,
  nameClassName,
}: {
  user: BookRequestData['requestedBy'];
  nameClassName: string;
}) => (
  <Link href={`/users/${user.id}`} className="group flex items-center">
    <span className="avatar-sm">
      <CachedImage
        type="avatar"
        src={user.avatar}
        alt=""
        className="avatar-sm object-cover"
        width={20}
        height={20}
      />
    </span>
    <span className={nameClassName}>{user.displayName}</span>
  </Link>
);

/** Shown when the book behind a request cannot be loaded. */
const BookRequestCardError = ({ request }: { request: BookRequestData }) => {
  const { hasPermission } = useUser();
  const intl = useIntl();

  const deleteRequest = async () => {
    await axios.delete(`/api/v1/media/${request.media.id}`);
    mutate('/api/v1/media?filter=allavailable&take=20&sort=mediaAdded');
    mutate('/api/v1/request?filter=all&take=10&sort=modified&skip=0');
    mutate('/api/v1/request/count');
  };

  return (
    <div
      className="relative flex w-72 overflow-hidden rounded-xl bg-gray-800 p-4 text-gray-400 shadow ring-1 ring-red-500 sm:w-96"
      data-testid="request-card"
    >
      <div className="w-20 sm:w-28">
        <div className="w-full" style={{ paddingBottom: '150%' }}>
          <div className="absolute inset-0 z-10 flex min-w-0 flex-1 flex-col p-4">
            <div
              className="whitespace-normal text-base font-bold text-white sm:text-lg"
              data-testid="request-card-title"
            >
              {intl.formatMessage(messages.mediaerror)}
            </div>
            {hasPermission(
              [Permission.MANAGE_REQUESTS, Permission.REQUEST_VIEW],
              { type: 'or' }
            ) && (
              <div className="card-field !hidden sm:!block">
                <Requester
                  user={request.requestedBy}
                  nameClassName="truncate group-hover:underline"
                />
              </div>
            )}
            <div className="mt-2 flex items-center text-sm sm:mt-1">
              <span className="mr-2 hidden font-bold sm:block">
                {intl.formatMessage(globalMessages.status)}
              </span>
              <RequestStatusBadge
                request={request}
                title={intl.formatMessage(messages.unknowntitle)}
              />
            </div>
            <div className="flex flex-1 items-end space-x-2">
              {hasPermission(Permission.MANAGE_REQUESTS) &&
                request.media.id && (
                  <>
                    <Button
                      buttonType="danger"
                      buttonSize="sm"
                      className="mt-4 hidden sm:block"
                      onClick={() => deleteRequest()}
                    >
                      <TrashIcon />
                      <span>{intl.formatMessage(globalMessages.delete)}</span>
                    </Button>
                    <Tooltip
                      content={intl.formatMessage(messages.deleterequest)}
                    >
                      <Button
                        buttonType="danger"
                        buttonSize="sm"
                        className="mt-4 sm:hidden"
                        onClick={() => deleteRequest()}
                      >
                        <TrashIcon />
                      </Button>
                    </Tooltip>
                  </>
                )}
            </div>
          </div>
        </div>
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
  const { user, hasPermission } = useUser();
  const canManage = hasPermission(Permission.MANAGE_REQUESTS);
  const href = `/book/${requestData.media.hardcoverId}`;
  const title = book?.title ?? intl.formatMessage(messages.unknowntitle);

  if (!book && !state.error) {
    return (
      <div ref={state.ref}>
        <RequestCardPlaceholder />
      </div>
    );
  }

  if (!book) {
    return (
      <div ref={state.ref}>
        <BookRequestCardError request={requestData} />
      </div>
    );
  }

  return (
    <>
      <EditModal state={state} request={requestData} />
      <div
        ref={state.ref}
        className="relative flex w-72 overflow-hidden rounded-xl bg-gray-800 bg-cover bg-center p-4 text-gray-400 shadow ring-1 ring-gray-700 sm:w-96"
        data-testid="request-card"
      >
        <div
          className="relative z-10 flex min-w-0 flex-1 flex-col pr-4"
          data-testid="request-card-title"
        >
          <div className="hidden text-xs font-medium text-white sm:flex">
            {book?.releaseYear}
          </div>
          <Link
            href={href}
            className="overflow-hidden overflow-ellipsis whitespace-nowrap text-base font-bold text-white hover:underline sm:text-lg"
          >
            {title}
          </Link>
          {hasPermission(
            [Permission.MANAGE_REQUESTS, Permission.REQUEST_VIEW],
            {
              type: 'or',
            }
          ) && (
            <div className="card-field">
              <Requester
                user={requestData.requestedBy}
                nameClassName="truncate font-semibold group-hover:text-white group-hover:underline"
              />
            </div>
          )}
          <FormatRow
            request={requestData}
            className="my-0.5 hidden items-center text-sm sm:my-1 sm:flex"
            nameClassName="mr-2 font-bold"
            listClassName="hide-scrollbar overflow-x-scroll"
          />
          <div className="mt-2 flex items-center text-sm sm:mt-1">
            <span className="mr-2 hidden font-bold sm:block">
              {intl.formatMessage(globalMessages.status)}
            </span>
            <RequestStatusBadge request={requestData} title={title} />
          </div>
          <div className="flex flex-1 items-end space-x-2">
            {requestData.status === MediaRequestStatus.FAILED && canManage && (
              <Button
                buttonType="primary"
                buttonSize="sm"
                disabled={state.isRetrying}
                onClick={() => state.retryRequest()}
              >
                <ArrowPathIcon
                  className={state.isRetrying ? 'animate-spin' : ''}
                  style={{ marginRight: '0', animationDirection: 'reverse' }}
                />
                <span className="ml-1.5 hidden sm:block">
                  {intl.formatMessage(globalMessages.retry)}
                </span>
              </Button>
            )}
            {requestData.status === MediaRequestStatus.PENDING && canManage && (
              <>
                <div>
                  <Button
                    buttonType="success"
                    buttonSize="sm"
                    className="hidden sm:block"
                    onClick={() => state.modifyRequest('approve')}
                    disabled={state.updatingType !== null}
                  >
                    {state.updatingType === 'approve' ? (
                      <Spinner />
                    ) : (
                      <CheckIcon />
                    )}
                    <span>{intl.formatMessage(globalMessages.approve)}</span>
                  </Button>
                  <Tooltip
                    content={intl.formatMessage(messages.approverequest)}
                  >
                    <Button
                      buttonType="success"
                      buttonSize="sm"
                      className="sm:hidden"
                      onClick={() => state.modifyRequest('approve')}
                      disabled={state.updatingType !== null}
                    >
                      {state.updatingType === 'approve' ? (
                        <Spinner />
                      ) : (
                        <CheckIcon />
                      )}
                    </Button>
                  </Tooltip>
                </div>
                <div>
                  <Button
                    buttonType="danger"
                    buttonSize="sm"
                    className="hidden sm:block"
                    onClick={() => state.modifyRequest('decline')}
                    disabled={state.updatingType !== null}
                  >
                    {state.updatingType === 'decline' ? (
                      <Spinner />
                    ) : (
                      <XMarkIcon />
                    )}
                    <span>{intl.formatMessage(globalMessages.decline)}</span>
                  </Button>
                  <Tooltip
                    content={intl.formatMessage(messages.declinerequest)}
                  >
                    <Button
                      buttonType="danger"
                      buttonSize="sm"
                      className="sm:hidden"
                      onClick={() => state.modifyRequest('decline')}
                      disabled={state.updatingType !== null}
                    >
                      {state.updatingType === 'decline' ? (
                        <Spinner />
                      ) : (
                        <XMarkIcon />
                      )}
                    </Button>
                  </Tooltip>
                </div>
              </>
            )}
            {requestData.status === MediaRequestStatus.PENDING &&
              !canManage &&
              requestData.requestedBy.id === user?.id && (
                <div>
                  <Button
                    buttonType="primary"
                    buttonSize="sm"
                    className="hidden sm:block"
                    onClick={() => state.setShowEditModal(true)}
                    disabled={state.updatingType !== null}
                  >
                    <PencilIcon />
                    <span>{intl.formatMessage(globalMessages.edit)}</span>
                  </Button>
                  <Tooltip content={intl.formatMessage(messages.editrequest)}>
                    <Button
                      buttonType="primary"
                      buttonSize="sm"
                      className="sm:hidden"
                      onClick={() => state.setShowEditModal(true)}
                      disabled={state.updatingType !== null}
                    >
                      <PencilIcon />
                    </Button>
                  </Tooltip>
                </div>
              )}
            {requestData.status === MediaRequestStatus.PENDING &&
              !canManage &&
              requestData.requestedBy.id === user?.id && (
                <div>
                  <Button
                    buttonType="danger"
                    buttonSize="sm"
                    className="hidden sm:block"
                    onClick={() => state.deleteRequest()}
                  >
                    <XMarkIcon />
                    <span>{intl.formatMessage(globalMessages.cancel)}</span>
                  </Button>
                  <Tooltip content={intl.formatMessage(messages.cancelrequest)}>
                    <Button
                      buttonType="danger"
                      buttonSize="sm"
                      className="sm:hidden"
                      onClick={() => state.deleteRequest()}
                    >
                      <XMarkIcon />
                    </Button>
                  </Tooltip>
                </div>
              )}
          </div>
        </div>
        <Link
          href={href}
          className="relative aspect-[2/3] w-20 flex-shrink-0 scale-100 transform-gpu cursor-pointer self-start overflow-hidden rounded-md shadow-sm transition duration-300 hover:scale-105 hover:shadow-md sm:w-28"
        >
          {/* Book covers vary in shape; a fixed 2:3 frame keeps the card the same height as movie and series cards. */}
          <CachedImage
            type="hardcover"
            src={book?.coverUrl || '/images/seerr_poster_not_found.png'}
            alt=""
            sizes="(min-width: 640px) 112px, 80px"
            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
            fill
          />
        </Link>
      </div>
    </>
  );
};

interface BookRequestItemProps {
  request: BookRequestData;
  revalidateList: () => void;
}

const RequestedBy = ({
  date,
  user,
}: {
  date: Date | string;
  user: BookRequestData['requestedBy'];
}) => {
  const intl = useIntl();

  return (
    <span className="flex truncate text-sm text-gray-300">
      {intl.formatMessage(messages.modifieduserdate, {
        date: (
          <FormattedRelativeTime
            value={Math.floor((new Date(date).getTime() - Date.now()) / 1000)}
            updateIntervalInSeconds={1}
            numeric="auto"
          />
        ),
        user: (
          <Link
            href={`/users/${user.id}`}
            className="group flex items-center truncate"
          >
            <span className="avatar-sm ml-1.5">
              <CachedImage
                type="avatar"
                src={user.avatar}
                alt=""
                className="avatar-sm object-cover"
                width={20}
                height={20}
              />
            </span>
            <span className="truncate text-sm font-semibold group-hover:text-white group-hover:underline">
              {user.displayName}
            </span>
          </Link>
        ),
      })}
    </span>
  );
};

export const BookRequestItem = ({
  request,
  revalidateList,
}: BookRequestItemProps) => {
  const state = useBookRequest(request, revalidateList);
  const { requestData, book } = state;
  const intl = useIntl();
  const { user, hasPermission } = useUser();
  const canManage = hasPermission(Permission.MANAGE_REQUESTS);
  const href = `/book/${requestData.media.hardcoverId}`;
  const title = book?.title ?? intl.formatMessage(messages.unknowntitle);

  if (!book && !state.error) {
    return (
      <div
        className="h-64 w-full animate-pulse rounded-xl bg-gray-800 xl:h-28"
        ref={state.ref}
      />
    );
  }

  return (
    <>
      <EditModal state={state} request={requestData} />
      <div
        ref={state.ref}
        data-testid="book-request-item"
        className="relative flex w-full flex-col justify-between overflow-hidden rounded-xl bg-gray-800 py-2 text-gray-400 shadow-md ring-1 ring-gray-700 xl:h-28 xl:flex-row"
      >
        <div className="relative flex w-full flex-col justify-between overflow-hidden sm:flex-row">
          <div className="relative z-10 flex w-full items-center overflow-hidden pl-4 pr-4 sm:pr-0 xl:w-7/12 2xl:w-2/3">
            <Link
              href={href}
              className="relative h-auto w-12 flex-shrink-0 scale-100 transform-gpu overflow-hidden rounded-md transition duration-300 hover:scale-105"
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
            <div className="flex flex-col justify-center overflow-hidden pl-2 xl:pl-4">
              <div className="pt-0.5 text-xs font-medium text-white sm:pt-1">
                {book?.releaseYear}
              </div>
              <Link
                href={href}
                className="mr-2 min-w-0 truncate text-lg font-bold text-white hover:underline xl:text-xl"
              >
                {title}
              </Link>
              <FormatRow
                request={requestData}
                className="card-field"
                nameClassName="card-field-name"
                listClassName="hide-scrollbar flex flex-nowrap overflow-x-scroll"
              />
            </div>
          </div>
          <div className="z-10 ml-4 mt-4 flex w-full flex-col justify-center gap-1 overflow-hidden pr-4 text-sm sm:ml-2 sm:mt-0 xl:flex-1 xl:pr-0">
            <div className="card-field">
              <span className="card-field-name">
                {intl.formatMessage(globalMessages.status)}
              </span>
              <RequestStatusBadge request={requestData} title={title} />
            </div>
            <div className="card-field">
              {hasPermission(
                [Permission.MANAGE_REQUESTS, Permission.REQUEST_VIEW],
                { type: 'or' }
              ) ? (
                <>
                  <span className="card-field-name">
                    {intl.formatMessage(messages.requested)}
                  </span>
                  <RequestedBy
                    date={requestData.createdAt}
                    user={requestData.requestedBy}
                  />
                </>
              ) : (
                <>
                  <span className="card-field-name">
                    {intl.formatMessage(messages.requesteddate)}
                  </span>
                  <span className="flex truncate text-sm text-gray-300">
                    <FormattedRelativeTime
                      value={Math.floor(
                        (new Date(requestData.createdAt).getTime() -
                          Date.now()) /
                          1000
                      )}
                      updateIntervalInSeconds={1}
                      numeric="auto"
                    />
                  </span>
                </>
              )}
            </div>
            {requestData.modifiedBy && (
              <div className="card-field">
                <span className="card-field-name">
                  {intl.formatMessage(messages.modified)}
                </span>
                <RequestedBy
                  date={requestData.updatedAt}
                  user={requestData.modifiedBy}
                />
              </div>
            )}
          </div>
        </div>
        <div className="z-10 mt-4 flex w-full flex-col justify-center space-y-2 pl-4 pr-4 xl:mt-0 xl:w-96 xl:items-end xl:pl-0">
          {requestData.status === MediaRequestStatus.FAILED && canManage && (
            <Button
              className="w-full"
              buttonType="primary"
              disabled={state.isRetrying}
              onClick={() => state.retryRequest()}
            >
              <ArrowPathIcon
                className={state.isRetrying ? 'animate-spin' : ''}
                style={{ animationDirection: 'reverse' }}
              />
              <span>
                {intl.formatMessage(
                  state.isRetrying
                    ? globalMessages.retrying
                    : globalMessages.retry
                )}
              </span>
            </Button>
          )}
          {requestData.status !== MediaRequestStatus.PENDING && canManage && (
            <ConfirmButton
              onClick={() => state.deleteRequest()}
              confirmText={intl.formatMessage(globalMessages.areyousure)}
              className="w-full"
            >
              <TrashIcon />
              <span>{intl.formatMessage(messages.deleterequest)}</span>
            </ConfirmButton>
          )}
          {requestData.status === MediaRequestStatus.PENDING && canManage && (
            <div className="flex w-full flex-row space-x-2">
              <span className="w-full">
                <Button
                  className="w-full"
                  buttonType="success"
                  onClick={() => state.modifyRequest('approve')}
                  disabled={state.updatingType !== null}
                >
                  {state.updatingType === 'approve' ? (
                    <Spinner />
                  ) : (
                    <CheckIcon />
                  )}
                  <span>{intl.formatMessage(globalMessages.approve)}</span>
                </Button>
              </span>
              <span className="w-full">
                <Button
                  className="w-full"
                  buttonType="danger"
                  onClick={() => state.modifyRequest('decline')}
                  disabled={state.updatingType !== null}
                >
                  {state.updatingType === 'decline' ? (
                    <Spinner />
                  ) : (
                    <XMarkIcon />
                  )}
                  <span>{intl.formatMessage(globalMessages.decline)}</span>
                </Button>
              </span>
            </div>
          )}
          {requestData.status === MediaRequestStatus.PENDING &&
            (canManage || requestData.requestedBy.id === user?.id) && (
              <span className="w-full">
                <Button
                  className="w-full"
                  buttonType="primary"
                  onClick={() => state.setShowEditModal(true)}
                  disabled={state.updatingType !== null}
                >
                  <PencilIcon />
                  <span>{intl.formatMessage(messages.editrequest)}</span>
                </Button>
              </span>
            )}
          {requestData.status === MediaRequestStatus.PENDING &&
            !canManage &&
            requestData.requestedBy.id === user?.id && (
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
      </div>
    </>
  );
};
