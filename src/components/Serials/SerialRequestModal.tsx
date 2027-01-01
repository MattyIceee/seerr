import Badge from '@app/components/Common/Badge';
import Modal from '@app/components/Common/Modal';
import {
  takenUnits,
  toRequestUnits,
} from '@app/components/Serials/requestUnits';
import useToasts from '@app/hooks/useToasts';
import { Permission, useUser } from '@app/hooks/useUser';
import globalMessages from '@app/i18n/globalMessages';
import defineMessages from '@app/utils/defineMessages';
import { Transition } from '@headlessui/react';
import { MediaRequestStatus } from '@server/constants/media';
import type { ThothProfile, ThothRootFolder } from '@server/serials/api/thoth';
import type {
  SerialRequestInfo,
  SerialUnitInfo,
} from '@server/serials/lib/mediaInfo';
import axios from 'axios';
import { useState } from 'react';
import { useIntl } from 'react-intl';
import useSWR from 'swr';

const messages = defineMessages('components.Serials.SerialRequestModal', {
  request: 'Request {title}',
  rootFolder: 'Root Folder',
  profile: 'Quality Profile',
  requesting: 'Requesting…',
  requestButton: 'Request',
  allVolumes: 'All volumes',
  allIssues: 'All issues',
  wholeSeries: 'The whole series',
  andNew: 'and new ones as they come out',
  chapters: 'Chapters',
  volumeNumber: 'Volume {volume}',
  issueNumber: '#{number}',
  tbdVolume: 'TBD volume',
  requested: 'Requested {title}.',
  failed: 'Something went wrong while requesting {title}.',
  nothing: 'Everything here is already requested.',
});

/** One requestable unit: a volume (manga, light novels) or an issue (comics). */
export interface SerialUnitRow {
  /** The unit as sent to Seerr's server ("12", "1/2"). */
  unit: string;
  /** What the second column shows: a volume's chapter range, an issue's title. */
  detail?: string | null;
}

export interface SerialRequestModalProps {
  type: 'manga' | 'comic';
  seriesId: number;
  title: string;
  /** Volumes or issues, in order; empty for a manga series without volumes (whole series only). */
  units: SerialUnitRow[];
  /** Manga: chapters after the last volume, one "TBD volume" row. */
  loose?: { from: number; to: number } | null;
  /** The series still runs: "all" then also follows new units (design D13). */
  ongoing?: boolean;
  requests?: SerialRequestInfo[];
  /** What Kavita already holds (`media_unit`): shown as available, not requestable. */
  held?: SerialUnitInfo[];
  /** Thoth's kind for the series (light novels are manga with format `novel`), for the root folder/profile choice. */
  thothKind?: 'manga' | 'novel' | 'comic';
  onComplete: () => void;
  onCancel: () => void;
}

/** TV's switch (`TvRequestModal`), as a component. */
const Toggle = ({
  checked,
  disabled,
  label,
  onChange,
}: {
  checked: boolean;
  disabled?: boolean;
  label: string;
  onChange: () => void;
}) => (
  <span
    role="checkbox"
    tabIndex={disabled ? -1 : 0}
    aria-checked={checked}
    aria-disabled={disabled}
    aria-label={label}
    onClick={() => !disabled && onChange()}
    onKeyDown={(e) => {
      if (!disabled && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        onChange();
      }
    }}
    className={`relative inline-flex h-5 w-10 flex-shrink-0 items-center justify-center pt-2 focus:outline-none ${
      disabled ? 'cursor-default opacity-50' : 'cursor-pointer'
    }`}
  >
    <span
      aria-hidden="true"
      className={`${
        checked ? 'bg-indigo-500' : 'bg-gray-700'
      } absolute mx-auto h-4 w-9 rounded-full transition-colors duration-200 ease-in-out`}
    />
    <span
      aria-hidden="true"
      className={`${
        checked ? 'translate-x-5' : 'translate-x-0'
      } absolute left-0 inline-block h-5 w-5 rounded-full border border-gray-200 bg-white shadow transition-transform duration-200 ease-in-out`}
    />
  </span>
);

const StatusBadge = ({ status }: { status?: MediaRequestStatus }) => {
  const intl = useIntl();
  switch (status) {
    case MediaRequestStatus.PENDING:
      return (
        <Badge badgeType="warning">
          {intl.formatMessage(globalMessages.pending)}
        </Badge>
      );
    case MediaRequestStatus.APPROVED:
      return (
        <Badge badgeType="primary">
          {intl.formatMessage(globalMessages.requested)}
        </Badge>
      );
    case MediaRequestStatus.COMPLETED:
      return (
        <Badge badgeType="success">
          {intl.formatMessage(globalMessages.available)}
        </Badge>
      );
    default:
      return <Badge>{intl.formatMessage(globalMessages.notrequested)}</Badge>;
  }
};

const headCell =
  'bg-gray-700/80 px-2 py-3 text-left text-xs font-medium uppercase leading-4 tracking-wider text-gray-200 md:px-6';
const cell = 'whitespace-nowrap px-2 py-3 text-sm leading-5 md:px-6';

const SerialRequestModalContent = ({
  type,
  seriesId,
  title,
  units,
  loose,
  ongoing,
  requests,
  held,
  thothKind,
  onComplete,
  onCancel,
}: SerialRequestModalProps) => {
  const intl = useIntl();
  const { addToast } = useToasts();
  const taken = takenUnits(requests, held);
  const showLoose = type === 'manga' && units.length > 0 && !!loose;
  const ordered = units.map((row) => row.unit);
  const open = ordered.filter((unit) => !taken.has(unit));
  const looseOpen = showLoose && !taken.loose;
  const [all, setAll] = useState(false);
  const [chosen, setChosen] = useState<string[]>([]);
  const [withLoose, setWithLoose] = useState(false);
  const [busy, setBusy] = useState(false);
  const { hasPermission } = useUser();
  const advanced = hasPermission(
    [Permission.REQUEST_ADVANCED, Permission.MANAGE_REQUESTS],
    { type: 'or' }
  );
  const kind = thothKind ?? (type === 'comic' ? 'comic' : 'manga');
  const { data: options } = useSWR<{
    rootFolders: ThothRootFolder[];
    profiles: ThothProfile[];
  }>(
    advanced
      ? `/api/v1/${type === 'manga' ? 'manga' : 'comics'}/thoth-options`
      : null
  );
  const folders = options?.rootFolders.filter((f) => f.kind === kind) ?? [];
  const profiles = options?.profiles.filter((p) => p.kind === kind) ?? [];
  const [rootFolder, setRootFolder] = useState<string>();
  const [profileId, setProfileId] = useState<number>();

  /** Leaving "all": every open unit stays chosen except the one being switched off. */
  const leaveAll = () => {
    setAll(false);
    setChosen(open);
    setWithLoose(looseOpen);
  };

  const toggleUnit = (unit: string) => {
    if (all) {
      leaveAll();
      setChosen(open.filter((other) => other !== unit));
      return;
    }
    setChosen(
      chosen.includes(unit)
        ? chosen.filter((other) => other !== unit)
        : [...chosen, unit]
    );
  };

  const toggleLoose = () => {
    if (all) {
      leaveAll();
      setWithLoose(false);
      return;
    }
    setWithLoose(!withLoose);
  };

  const toggleAll = () => {
    setAll(!all);
    setChosen([]);
    setWithLoose(false);
  };

  const body = () =>
    all
      ? { isLoose: showLoose }
      : { ...toRequestUnits(chosen, ordered), isLoose: withLoose };

  const canSubmit =
    !busy && !taken.all && (all || chosen.length > 0 || withLoose);

  const submit = async () => {
    setBusy(true);
    try {
      await axios.post(
        `/api/v1/${type === 'manga' ? 'manga' : 'comics'}/request`,
        { seriesId, ...body(), rootFolder, profileId }
      );
      addToast(intl.formatMessage(messages.requested, { title }), {
        appearance: 'success',
        autoDismiss: true,
      });
      onComplete();
    } catch {
      addToast(intl.formatMessage(messages.failed, { title }), {
        appearance: 'error',
        autoDismiss: true,
      });
    } finally {
      setBusy(false);
    }
  };

  const allLabel = intl.formatMessage(
    type === 'comic'
      ? messages.allIssues
      : units.length
        ? messages.allVolumes
        : messages.wholeSeries
  );
  const label = (unit: string) =>
    type === 'comic'
      ? intl.formatMessage(messages.issueNumber, { number: unit })
      : intl.formatMessage(messages.volumeNumber, { volume: unit });

  return (
    <Modal
      title={intl.formatMessage(messages.request, { title })}
      onCancel={onCancel}
      onOk={() => submit()}
      okDisabled={!canSubmit}
      okText={intl.formatMessage(
        busy ? messages.requesting : messages.requestButton
      )}
      okButtonType="primary"
    >
      {!taken.all && (folders.length > 1 || profiles.length > 1) && (
        <div className="mb-4 grid gap-4 sm:grid-cols-2">
          <label className="block text-sm text-gray-300">
            {intl.formatMessage(messages.rootFolder)}
            <select
              className="mt-1"
              value={rootFolder ?? folders[0]?.path ?? ''}
              onChange={(event) => setRootFolder(event.target.value)}
            >
              {folders.map((folder) => (
                <option key={folder.id} value={folder.path}>
                  {folder.path}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-sm text-gray-300">
            {intl.formatMessage(messages.profile)}
            <select
              className="mt-1"
              value={profileId ?? profiles[0]?.id ?? ''}
              onChange={(event) => setProfileId(Number(event.target.value))}
            >
              {profiles.map((profile) => (
                <option key={profile.id} value={profile.id}>
                  {profile.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
      {taken.all ? (
        <p>{intl.formatMessage(messages.nothing)}</p>
      ) : (
        <div
          className="max-h-[60vh] overflow-y-auto rounded-lg border border-gray-700 shadow backdrop-blur"
          data-testid="serial-request-modal"
        >
          <table className="min-w-full">
            <thead className="sticky top-0 z-10">
              <tr>
                <th className="w-16 bg-gray-700/80 px-4 py-3">
                  <Toggle checked={all} label={allLabel} onChange={toggleAll} />
                </th>
                <th className={headCell} colSpan={2}>
                  {allLabel}
                  {ongoing && (
                    <span className="ml-1 normal-case tracking-normal text-gray-400">
                      ({intl.formatMessage(messages.andNew)})
                    </span>
                  )}
                </th>
                <th className={headCell}>
                  {intl.formatMessage(globalMessages.status)}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-700">
              {units.map((row) => {
                const status = taken.statusOf(row.unit);
                return (
                  <tr key={row.unit}>
                    <td className="px-4 py-3">
                      <Toggle
                        checked={
                          status !== undefined ||
                          all ||
                          chosen.includes(row.unit)
                        }
                        disabled={status !== undefined}
                        label={label(row.unit)}
                        onChange={() => toggleUnit(row.unit)}
                      />
                    </td>
                    <td className={`${cell} font-medium text-gray-100`}>
                      {label(row.unit)}
                    </td>
                    <td
                      className={`${cell} max-w-[14rem] truncate text-gray-300`}
                    >
                      {row.detail}
                    </td>
                    <td className={cell}>
                      <StatusBadge status={status} />
                    </td>
                  </tr>
                );
              })}
              {showLoose && loose && (
                <tr>
                  <td className="px-4 py-3">
                    <Toggle
                      checked={!looseOpen || all || withLoose}
                      disabled={!looseOpen}
                      label={intl.formatMessage(messages.tbdVolume)}
                      onChange={toggleLoose}
                    />
                  </td>
                  <td className={`${cell} font-medium text-gray-100`}>
                    {intl.formatMessage(messages.tbdVolume)}
                  </td>
                  <td className={`${cell} text-gray-300`}>
                    {intl.formatMessage(messages.chapters)} {loose.from}–
                    {loose.to}
                  </td>
                  <td className={cell}>
                    <StatusBadge status={taken.looseStatus()} />
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  );
};

/** Request a manga or comic series (fork, design §8.7 and §16 Step 5c): TV's table of units with a switch each. */
const SerialRequestModal = ({
  show,
  ...props
}: SerialRequestModalProps & { show: boolean }) => (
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
    {show && <SerialRequestModalContent {...props} />}
  </Transition>
);

export default SerialRequestModal;
