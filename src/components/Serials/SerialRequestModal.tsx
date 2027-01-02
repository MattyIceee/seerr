import BookQuotaDisplay from '@app/components/Books/BookRequestModal/BookQuotaDisplay';
import Alert from '@app/components/Common/Alert';
import Badge from '@app/components/Common/Badge';
import LoadingSpinner from '@app/components/Common/LoadingSpinner';
import Modal from '@app/components/Common/Modal';
import { useEditionKindLabel } from '@app/components/Serials/SerialEditions';
import {
  comicVolumeRows,
  mangaVolumeRows,
  requestableEditions,
  toEditionBody,
  type EditionItem,
} from '@app/components/Serials/editions';
import {
  takenUnits,
  toRequestUnits,
} from '@app/components/Serials/requestUnits';
import { serialImageUrl } from '@app/components/Serials/serialImage';
import useSettings from '@app/hooks/useSettings';
import useToasts from '@app/hooks/useToasts';
import { Permission, useUser } from '@app/hooks/useUser';
import globalMessages from '@app/i18n/globalMessages';
import defineMessages from '@app/utils/defineMessages';
import { Transition } from '@headlessui/react';
import type { BookQuotaResponse } from '@server/books/interfaces/book';
import { autoApprovesSerial } from '@server/books/lib/permissionsExt';
import { MediaRequestStatus } from '@server/constants/media';
import type { MangaEditionVolumes } from '@server/serials/api/scriptorium';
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
  requestMangaTitle: 'Request Manga',
  requestComicTitle: 'Request Comic',
  requestadmin: 'This request will be approved automatically.',
  advanced: 'Advanced',
  rootFolder: 'Root Folder',
  profile: 'Quality Profile',
  requesting: 'Requesting…',
  requestButton: 'Request',
  selectVolumes: 'Select Volume(s)',
  selectIssues: 'Select Issue(s)',
  allVolumes: 'All Volumes',
  allIssues: 'All Issues',
  wholeSeries: 'The whole series',
  chapters: 'Chapters',
  volumeNumber: 'Volume {volume}',
  issueNumber: 'Issue #{number}',
  tbdVolume: 'TBD',
  requested: 'Requested {title}.',
  failed: 'Something went wrong while requesting {title}.',
  nothing: 'Everything here is already requested.',
  edition: 'Edition',
  singleIssues: 'Single Issues',
  standardEdition: 'Standard',
  wholeEdition: 'The whole edition',
  contents: 'Contents',
  volumeTitle: 'Title',
});

/** One requestable unit: a volume (manga, light novels) or an issue (comics). */
export interface SerialUnitRow {
  /** The unit as sent to Seerr's server ("12", "1/2"). */
  unit: string;
  /** Manga: the volume's chapter range ("1–8"); comics show none. */
  detail?: string | null;
}

export interface SerialRequestModalProps {
  type: 'manga' | 'comic';
  seriesId: number;
  title: string;
  /** Manga: the AniList banner behind the dialog, like TV's backdrop. */
  backdrop?: string | null;
  /** Volumes or issues, in order; empty for a manga series without volumes (whole series only). */
  units: SerialUnitRow[];
  /** Manga: chapters after the last volume, one "TBD volume" row. */
  loose?: { from: number; to: number } | null;
  requests?: SerialRequestInfo[];
  /** What Kavita already holds (`media_unit`): shown as available, not requestable. */
  held?: SerialUnitInfo[];
  /** Thoth's kind for the series (light novels are manga with format `novel`), for the root folder/profile choice. */
  thothKind?: 'manga' | 'novel' | 'comic';
  /**
   * The series' collected editions (catalog plan §7): the edition picker offers "Single Issues" / "Standard" (the
   * units above, the default) plus each of these; choosing one lists that edition's volumes instead.
   */
  editions?: EditionItem[];
  onComplete: () => void;
  onCancel: () => void;
}

/** TV's switch (`TvRequestModal`), as a component. */
export const Toggle = ({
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

// TvRequestModal's classes: tight padding on phones, so the table fits at its natural width.
const headCell =
  'bg-gray-700/80 py-3 text-left text-xs font-medium uppercase leading-4 tracking-wider text-gray-200 md:px-6';
const unitCell =
  'whitespace-nowrap px-1 py-4 text-sm font-medium leading-5 text-gray-100 md:px-6';
const detailCell =
  'whitespace-nowrap px-5 py-4 text-sm leading-5 text-gray-200 md:px-6';
// What a trade collects can be long: it wraps.
const editionDetailCell = 'px-5 py-4 text-sm leading-5 text-gray-200 md:px-6';
const statusCell =
  'whitespace-nowrap py-4 pr-2 text-sm leading-5 text-gray-200 md:px-6';

const SerialRequestModalContent = ({
  type,
  seriesId,
  title,
  backdrop,
  units,
  loose,
  requests,
  held,
  thothKind,
  editions,
  onComplete,
  onCancel,
}: SerialRequestModalProps) => {
  const intl = useIntl();
  const { addToast } = useToasts();
  const { currentSettings } = useSettings();
  const kindLabel = useEditionKindLabel();
  const choices = requestableEditions(editions ?? []);
  const [editionId, setEditionId] = useState('');
  const edition = choices.find((choice) => choice.sourceId === editionId);
  // A manga edition's books come from their own endpoint; a comic edition carries its volumes.
  const { data: books, error: booksError } = useSWR<MangaEditionVolumes>(
    edition?.volumesUrl ?? null
  );
  const loadingRows = !!edition?.volumesUrl && !books && !booksError;
  const rows: SerialUnitRow[] = !edition
    ? units
    : edition.volumesUrl
      ? mangaVolumeRows(books?.volumes ?? [])
      : comicVolumeRows(edition);
  // Each edition is its own set of units: only its own requests count, and Kavita's units are Standard's.
  const taken = edition
    ? takenUnits(requests, [], edition.sourceId)
    : takenUnits(requests, held);
  const showLoose = !edition && type === 'manga' && units.length > 0 && !!loose;
  const ordered = rows.map((row) => row.unit);
  const open = ordered.filter((unit) => !taken.has(unit));
  const looseOpen = showLoose && !taken.loose;
  const [all, setAll] = useState(false);
  const [chosen, setChosen] = useState<string[]>([]);
  const [withLoose, setWithLoose] = useState(false);
  const [busy, setBusy] = useState(false);
  const { user, hasPermission } = useUser();
  const { data: quota } = useSWR<BookQuotaResponse>('/api/v1/book/quota', {
    revalidateOnMount: true,
  });
  const autoApprove = !!user && autoApprovesSerial(user, type);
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

  const chooseEdition = (sourceId: string) => {
    setEditionId(sourceId);
    setAll(false);
    setChosen([]);
    setWithLoose(false);
  };

  const toggleAll = () => {
    setAll(!all);
    setChosen([]);
    setWithLoose(false);
  };

  const body = () => {
    const picked = all
      ? { isLoose: showLoose }
      : { ...toRequestUnits(chosen, ordered), isLoose: withLoose };
    const editionBody = toEditionBody(edition);
    // An edition is requested in its own volumes (Thoth: unitKind volume, no loose chapters).
    return editionBody
      ? { ...picked, unitKind: 'volume', isLoose: false, edition: editionBody }
      : picked;
  };

  const canSubmit =
    !busy &&
    !loadingRows &&
    !taken.all &&
    (all || chosen.length > 0 || withLoose);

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
    edition
      ? rows.length
        ? messages.allVolumes
        : messages.wholeEdition
      : type === 'comic'
        ? messages.allIssues
        : units.length
          ? messages.allVolumes
          : messages.wholeSeries
  );
  const label = (unit: string) =>
    type === 'comic' && !edition
      ? intl.formatMessage(messages.issueNumber, { number: unit })
      : intl.formatMessage(messages.volumeNumber, { volume: unit });
  // Manga with volumes get TV's middle column (chapter ranges); comics have only the issue and its status. An
  // edition's volumes show what they collect (comics) or their subtitle (manga) there.
  const showChapters = edition
    ? rows.some((row) => row.detail)
    : type === 'manga' && units.length > 0;
  const detailHeader = intl.formatMessage(
    !edition
      ? messages.chapters
      : type === 'comic'
        ? messages.contents
        : messages.volumeTitle
  );
  const editionLabel = (choice: EditionItem) =>
    [
      choice.name,
      kindLabel(choice.kind),
      [choice.publisher, choice.year].filter(Boolean).join(', '),
    ]
      .filter(Boolean)
      .join(' · ');
  const nothingChosen = !all && chosen.length === 0 && !withLoose;

  return (
    <Modal
      title={intl.formatMessage(
        type === 'comic'
          ? messages.requestComicTitle
          : messages.requestMangaTitle
      )}
      subTitle={title}
      // Modal's backdrop image is TMDB-typed; a proxied path passes through it unchanged.
      backdrop={
        backdrop
          ? serialImageUrl(backdrop, currentSettings.cacheImages)
          : undefined
      }
      backgroundClickable
      onCancel={onCancel}
      onOk={() => submit()}
      okDisabled={!canSubmit}
      okText={intl.formatMessage(
        busy
          ? messages.requesting
          : nothingChosen && !taken.all
            ? type === 'comic' && !edition
              ? messages.selectIssues
              : messages.selectVolumes
            : messages.requestButton
      )}
      okButtonType="primary"
    >
      {choices.length > 0 && (
        <div className="mb-2 mt-6">
          <label htmlFor="serial-edition">
            {intl.formatMessage(messages.edition)}
          </label>
          <select
            id="serial-edition"
            data-testid="serial-edition-picker"
            value={editionId}
            onChange={(event) => chooseEdition(event.target.value)}
          >
            <option value="">
              {intl.formatMessage(
                type === 'comic'
                  ? messages.singleIssues
                  : messages.standardEdition
              )}
            </option>
            {choices.map((choice) => (
              <option key={choice.sourceId} value={choice.sourceId}>
                {editionLabel(choice)}
              </option>
            ))}
          </select>
        </div>
      )}
      {autoApprove && !taken.all && (
        <div className="mt-6">
          <Alert
            title={intl.formatMessage(messages.requestadmin)}
            type="info"
          />
        </div>
      )}
      {(quota?.limit ?? 0) > 0 && !taken.all && (
        <BookQuotaDisplay quota={quota} />
      )}
      {loadingRows ? (
        <LoadingSpinner />
      ) : taken.all ? (
        <p>{intl.formatMessage(messages.nothing)}</p>
      ) : (
        <div className="flex flex-col">
          <div className="-mx-4 sm:mx-0">
            <div className="inline-block min-w-full py-2 align-middle">
              <div
                className="max-h-[60vh] overflow-y-auto border border-gray-700 shadow backdrop-blur sm:rounded-lg"
                data-testid="serial-request-modal"
              >
                <table className="min-w-full">
                  <thead className="sticky top-0 z-10">
                    <tr>
                      <th className="w-16 bg-gray-700/80 px-4 py-3">
                        <Toggle
                          checked={all}
                          label={allLabel}
                          onChange={toggleAll}
                        />
                      </th>
                      <th className={`${headCell} px-1`}>{allLabel}</th>
                      {showChapters && (
                        <th className={`${headCell} px-5`}>{detailHeader}</th>
                      )}
                      <th className={`${headCell} px-2`}>
                        {intl.formatMessage(globalMessages.status)}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-700">
                    {rows.map((row) => {
                      const status = taken.statusOf(row.unit);
                      return (
                        <tr key={row.unit}>
                          <td className="whitespace-nowrap px-4 py-4 text-sm font-medium leading-5 text-gray-100">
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
                          <td className={unitCell}>{label(row.unit)}</td>
                          {showChapters && (
                            <td
                              className={
                                edition ? editionDetailCell : detailCell
                              }
                            >
                              {row.detail}
                            </td>
                          )}
                          <td className={statusCell}>
                            <StatusBadge status={status} />
                          </td>
                        </tr>
                      );
                    })}
                    {showLoose && loose && (
                      <tr>
                        <td className="whitespace-nowrap px-4 py-4 text-sm font-medium leading-5 text-gray-100">
                          <Toggle
                            checked={!looseOpen || all || withLoose}
                            disabled={!looseOpen}
                            label={intl.formatMessage(messages.tbdVolume)}
                            onChange={toggleLoose}
                          />
                        </td>
                        <td className={unitCell}>
                          {intl.formatMessage(messages.tbdVolume)}
                        </td>
                        <td className={detailCell}>
                          {loose.from}–{loose.to}
                        </td>
                        <td className={statusCell}>
                          <StatusBadge status={taken.looseStatus()} />
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}
      {advanced &&
        !taken.all &&
        (folders.length > 1 || profiles.length > 1) && (
          <>
            <div className="mb-2 mt-4 flex items-center text-lg font-semibold">
              {intl.formatMessage(messages.advanced)}
            </div>
            <div className="flex flex-col md:flex-row">
              {folders.length > 1 && (
                <div className="mb-3 w-full flex-shrink-0 flex-grow last:pr-0 md:w-1/4 md:pr-4">
                  <label htmlFor="serial-root-folder">
                    {intl.formatMessage(messages.rootFolder)}
                  </label>
                  <select
                    id="serial-root-folder"
                    value={rootFolder ?? folders[0]?.path ?? ''}
                    onChange={(event) => setRootFolder(event.target.value)}
                  >
                    {folders.map((folder) => (
                      <option key={folder.id} value={folder.path}>
                        {folder.path}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {profiles.length > 1 && (
                <div className="mb-3 w-full flex-shrink-0 flex-grow last:pr-0 md:w-1/4 md:pr-4">
                  <label htmlFor="serial-profile">
                    {intl.formatMessage(messages.profile)}
                  </label>
                  <select
                    id="serial-profile"
                    value={profileId ?? profiles[0]?.id ?? ''}
                    onChange={(event) =>
                      setProfileId(Number(event.target.value))
                    }
                  >
                    {profiles.map((profile) => (
                      <option key={profile.id} value={profile.id}>
                        {profile.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          </>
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
