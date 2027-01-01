import Button from '@app/components/Common/Button';
import ConfirmButton from '@app/components/Common/ConfirmButton';
import SlideOver from '@app/components/Common/SlideOver';
import IssueBlock from '@app/components/IssueBlock';
import RequestBlock from '@app/components/RequestBlock';
import useToasts from '@app/hooks/useToasts';
import { Permission, useUser } from '@app/hooks/useUser';
import globalMessages from '@app/i18n/globalMessages';
import defineMessages from '@app/utils/defineMessages';
import { ServerIcon } from '@heroicons/react/24/outline';
import { CheckCircleIcon, DocumentMinusIcon } from '@heroicons/react/24/solid';
import { IssueStatus } from '@server/constants/issue';
import { MediaRequestStatus, MediaStatus } from '@server/constants/media';
import type { MediaRequest } from '@server/entity/MediaRequest';
import type { SerialMediaInfo } from '@server/serials/lib/mediaInfo';
import axios from 'axios';
import { useIntl } from 'react-intl';

const messages = defineMessages('components.Serials.SerialManageSlideOver', {
  manageManga: 'Manage Manga',
  manageComic: 'Manage Comic',
  issues: 'Open Issues',
  requests: 'Requests',
  media: 'Media',
  advanced: 'Advanced',
  openThoth: 'Open in Thoth',
  markavailable: 'Mark as Available',
  clearData: 'Clear Data',
  clearDataWarning:
    '* This will irreversibly remove all data for this series, including any requests. If it is in your Kavita library, the media information will be recreated during the next scan.',
  clearDataError: 'Something went wrong while clearing the media data.',
});

interface SerialManageSlideOverProps {
  type: 'manga' | 'comic';
  show: boolean;
  title: string;
  mediaInfo?: SerialMediaInfo;
  onClose: () => void;
  revalidate: () => void;
}

/**
 * The Manage panel (gear) for a manga or comic series (fork): ManageSlideOver's requests, open issues, the Thoth
 * link and the admin actions. It has no "Remove from Thoth" (decided 2027-01-01; Thoth removes series itself).
 */
const SerialManageSlideOver = ({
  type,
  show,
  title,
  mediaInfo,
  onClose,
  revalidate,
}: SerialManageSlideOverProps) => {
  const intl = useIntl();
  const { hasPermission } = useUser();
  const { addToast } = useToasts();

  const requests = (mediaInfo?.requests ?? []).filter(
    (request) => request.status !== MediaRequestStatus.DECLINED
  );
  const openIssues = (mediaInfo?.issues ?? []).filter(
    (issue) => issue.status === IssueStatus.OPEN
  );

  const markAvailable = async () => {
    if (mediaInfo) {
      await axios.post(`/api/v1/media/${mediaInfo.id}/available`, {
        is4k: false,
      });
      revalidate();
    }
  };

  const clearData = async () => {
    if (mediaInfo) {
      try {
        await axios.delete(`/api/v1/media/${mediaInfo.id}`);
        revalidate();
        onClose();
      } catch {
        addToast(intl.formatMessage(messages.clearDataError), {
          appearance: 'error',
          autoDismiss: true,
        });
      }
    }
  };

  return (
    <SlideOver
      show={show}
      title={intl.formatMessage(
        type === 'manga' ? messages.manageManga : messages.manageComic
      )}
      onClose={onClose}
      subText={title}
    >
      <div className="space-y-6">
        {hasPermission([Permission.MANAGE_ISSUES, Permission.VIEW_ISSUES], {
          type: 'or',
        }) &&
          openIssues.length > 0 && (
            <div>
              <h3 className="mb-2 text-xl font-bold">
                {intl.formatMessage(messages.issues)}
              </h3>
              <div className="overflow-hidden rounded-md border border-gray-700 shadow">
                <ul>
                  {openIssues.map((issue) => (
                    <li
                      key={`manage-issue-${issue.id}`}
                      className="border-b border-gray-700 last:border-b-0"
                    >
                      <IssueBlock issue={issue} mediaType={type} />
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}
        {requests.length > 0 && (
          <div>
            <h3 className="mb-2 text-xl font-bold">
              {intl.formatMessage(messages.requests)}
            </h3>
            <div className="overflow-hidden rounded-md border border-gray-700 shadow">
              <ul>
                {requests.map((request) => (
                  <li
                    key={`manage-request-${request.id}`}
                    className="border-b border-gray-700 last:border-b-0"
                  >
                    <RequestBlock
                      // The serial request view carries every field RequestBlock reads for manga/comics.
                      request={request as unknown as MediaRequest}
                      onUpdate={revalidate}
                    />
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
        {hasPermission(Permission.ADMIN) && mediaInfo?.thothUrl && (
          <div>
            <h3 className="mb-2 text-xl font-bold">
              {intl.formatMessage(messages.media)}
            </h3>
            <a
              href={mediaInfo.thothUrl}
              target="_blank"
              rel="noreferrer"
              className="block"
            >
              <Button buttonType="ghost" className="w-full">
                <ServerIcon />
                <span>{intl.formatMessage(messages.openThoth)}</span>
              </Button>
            </a>
          </div>
        )}
        {hasPermission(Permission.ADMIN) &&
          mediaInfo &&
          mediaInfo.status !== MediaStatus.BLOCKLISTED && (
            <div>
              <h3 className="mb-2 text-xl font-bold">
                {intl.formatMessage(messages.advanced)}
              </h3>
              <div className="space-y-2">
                {mediaInfo.status !== MediaStatus.AVAILABLE && (
                  <Button
                    onClick={() => markAvailable()}
                    className="w-full"
                    buttonType="success"
                  >
                    <CheckCircleIcon />
                    <span>{intl.formatMessage(messages.markavailable)}</span>
                  </Button>
                )}
                <div>
                  <ConfirmButton
                    onClick={() => clearData()}
                    confirmText={intl.formatMessage(globalMessages.areyousure)}
                    className="w-full"
                  >
                    <DocumentMinusIcon />
                    <span>{intl.formatMessage(messages.clearData)}</span>
                  </ConfirmButton>
                  <div className="mt-2 text-xs text-gray-400">
                    {intl.formatMessage(messages.clearDataWarning)}
                  </div>
                </div>
              </div>
            </div>
          )}
      </div>
    </SlideOver>
  );
};

export default SerialManageSlideOver;
