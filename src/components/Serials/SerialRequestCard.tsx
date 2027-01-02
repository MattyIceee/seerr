import Badge from '@app/components/Common/Badge';
import Button from '@app/components/Common/Button';
import CachedImage from '@app/components/Common/CachedImage';
import ConfirmButton from '@app/components/Common/ConfirmButton';
import { describeUnits } from '@app/components/Serials/requestUnits';
import { mangaCoverUrl } from '@app/components/Serials/serials';
import useToasts from '@app/hooks/useToasts';
import { Permission, useUser } from '@app/hooks/useUser';
import globalMessages from '@app/i18n/globalMessages';
import defineMessages from '@app/utils/defineMessages';
import { MediaRequestStatus } from '@server/constants/media';
import type { MediaRequest } from '@server/entity/MediaRequest';
import type { NonFunctionProperties } from '@server/interfaces/api/common';
import type { ComicSeries, MangaSeries } from '@server/serials/api/scriptorium';
import type { SerialRequestInfo } from '@server/serials/lib/mediaInfo';
import axios from 'axios';
import Link from 'next/link';
import { useState } from 'react';
import { useInView } from 'react-intersection-observer';
import { FormattedRelativeTime, useIntl } from 'react-intl';
import useSWR from 'swr';

const messages = defineMessages('components.Serials.SerialRequestCard', {
  manga: 'Manga',
  comic: 'Comic',
  requested: 'Requested',
  all: 'All',
  inProgress: 'In progress',
  unknowntitle: 'Unknown Title',
  failed: 'Something went wrong while updating the request.',
});

export type SerialRequestData = NonFunctionProperties<MediaRequest> & {
  serialRequest?: SerialRequestInfo['serialRequest'];
};

const statusBadge = (status: MediaRequestStatus) => {
  switch (status) {
    case MediaRequestStatus.PENDING:
      return { type: 'warning' as const, message: globalMessages.pending };
    case MediaRequestStatus.APPROVED:
      return { type: 'primary' as const, message: globalMessages.processing };
    case MediaRequestStatus.COMPLETED:
      return { type: 'success' as const, message: globalMessages.available };
    case MediaRequestStatus.DECLINED:
      return { type: 'danger' as const, message: globalMessages.declined };
    default:
      return { type: 'danger' as const, message: globalMessages.failed };
  }
};

/**
 * A manga or comic request in the request lists and on the dashboard (fork). `wide` = the Requests page row.
 */
const SerialRequestCard = ({
  request,
  wide = false,
  revalidateList,
}: {
  request: SerialRequestData;
  wide?: boolean;
  revalidateList?: () => void;
}) => {
  const intl = useIntl();
  const { addToast } = useToasts();
  const { user, hasPermission } = useUser();
  const { ref, inView } = useInView({ triggerOnce: true });
  const [status, setStatus] = useState(request.status);
  const [busy, setBusy] = useState(false);
  const [deleted, setDeleted] = useState(false);
  const isManga = request.type === 'manga';
  const seriesId = request.media.externalId;
  const { data: series } = useSWR<MangaSeries | ComicSeries>(
    inView && seriesId
      ? `/api/v1/${isManga ? 'manga' : 'comics'}/series/${seriesId}`
      : null
  );
  const canManage = hasPermission(Permission.MANAGE_REQUESTS);
  const isOwnPending =
    request.requestedBy.id === user?.id &&
    status === MediaRequestStatus.PENDING;
  const title = series
    ? 'title' in series
      ? series.title
      : series.displayName
    : intl.formatMessage(messages.unknowntitle);
  const image = series
    ? 'title' in series
      ? mangaCoverUrl(series.cover)
      : series.image
    : null;
  const href = `/${isManga ? 'manga' : 'comics'}/${seriesId}`;
  const units = request.serialRequest;
  const unitText = [
    // A collected edition's name first ("Compendium, 1–2"); none = Standard.
    units?.edition?.name,
    describeUnits(units) ||
      (units?.isLoose ? '' : intl.formatMessage(messages.all)),
    units?.isLoose ? intl.formatMessage(messages.inProgress) : '',
  ]
    .filter(Boolean)
    .join(', ');
  const badge = statusBadge(status);

  const act = async (action: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await action();
      revalidateList?.();
    } catch {
      addToast(intl.formatMessage(messages.failed), {
        appearance: 'error',
        autoDismiss: true,
      });
    } finally {
      setBusy(false);
    }
  };

  if (deleted) {
    return null;
  }

  return (
    <div
      ref={ref}
      className={`relative flex overflow-hidden rounded-xl bg-gray-800 p-4 text-gray-400 shadow ring-1 ring-gray-700 ${
        wide ? 'w-full' : 'w-72 sm:w-96'
      }`}
      data-testid="serial-request-card"
    >
      <div className="flex min-w-0 flex-1 flex-col pr-4">
        <div className="text-xs font-medium uppercase text-white">
          {intl.formatMessage(isManga ? messages.manga : messages.comic)}
        </div>
        <Link
          href={href}
          className="overflow-hidden overflow-ellipsis whitespace-nowrap text-base font-bold text-white hover:underline sm:text-lg"
        >
          {title}
        </Link>
        {hasPermission([Permission.MANAGE_REQUESTS, Permission.REQUEST_VIEW], {
          type: 'or',
        }) && (
          <Link
            href={`/users/${request.requestedBy.id}`}
            className="truncate text-sm font-semibold hover:text-white hover:underline"
          >
            {request.requestedBy.displayName}
          </Link>
        )}
        <div className="mt-1 truncate text-sm">
          <span className="mr-2 font-bold">
            {intl.formatMessage(messages.requested)}
          </span>
          {unitText}
        </div>
        <div className="mt-1 flex items-center space-x-2 text-sm">
          <Badge badgeType={badge.type}>
            {intl.formatMessage(badge.message)}
          </Badge>
          <span className="text-xs">
            <FormattedRelativeTime
              value={Math.floor(
                (new Date(request.createdAt).getTime() - Date.now()) / 1000
              )}
              updateIntervalInSeconds={1}
              numeric="auto"
            />
          </span>
        </div>
        <div className="mt-2 flex flex-1 items-end space-x-2">
          {canManage && status === MediaRequestStatus.PENDING && (
            <>
              <Button
                buttonType="success"
                buttonSize="sm"
                disabled={busy}
                onClick={() =>
                  act(async () => {
                    await axios.post(`/api/v1/request/${request.id}/approve`);
                    setStatus(MediaRequestStatus.APPROVED);
                  })
                }
              >
                {intl.formatMessage(globalMessages.approve)}
              </Button>
              <Button
                buttonType="danger"
                buttonSize="sm"
                disabled={busy}
                onClick={() =>
                  act(async () => {
                    await axios.post(`/api/v1/request/${request.id}/decline`);
                    setStatus(MediaRequestStatus.DECLINED);
                  })
                }
              >
                {intl.formatMessage(globalMessages.decline)}
              </Button>
            </>
          )}
          {canManage && status === MediaRequestStatus.FAILED && (
            <Button
              buttonType="primary"
              buttonSize="sm"
              disabled={busy}
              onClick={() =>
                act(async () => {
                  await axios.post(`/api/v1/request/${request.id}/retry`);
                  setStatus(MediaRequestStatus.APPROVED);
                })
              }
            >
              {intl.formatMessage(globalMessages.retry)}
            </Button>
          )}
          {(canManage || isOwnPending) && (
            <ConfirmButton
              onClick={() =>
                act(async () => {
                  await axios.delete(`/api/v1/request/${request.id}`);
                  setDeleted(true);
                })
              }
              confirmText={intl.formatMessage(globalMessages.areyousure)}
              className="w-auto"
            >
              {intl.formatMessage(globalMessages.delete)}
            </ConfirmButton>
          )}
        </div>
      </div>
      <Link href={href} className="w-20 flex-shrink-0 sm:w-28">
        <CachedImage
          type="serial"
          src={image || '/images/seerr_poster_not_found.png'}
          alt=""
          className="h-auto w-full rounded-md shadow-sm"
          style={{ width: '100%', height: 'auto' }}
          width={600}
          height={900}
        />
      </Link>
    </div>
  );
};

export default SerialRequestCard;
