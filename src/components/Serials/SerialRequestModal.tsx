import Modal from '@app/components/Common/Modal';
import {
  takenUnits,
  toRequestUnits,
} from '@app/components/Serials/requestUnits';
import useToasts from '@app/hooks/useToasts';
import defineMessages from '@app/utils/defineMessages';
import { Transition } from '@headlessui/react';
import type { SerialRequestInfo } from '@server/serials/lib/mediaInfo';
import axios from 'axios';
import { useState } from 'react';
import { useIntl } from 'react-intl';

const messages = defineMessages('components.Serials.SerialRequestModal', {
  request: 'Request {title}',
  requesting: 'Requesting…',
  requestButton: 'Request',
  allVolumes: 'All volumes, and new ones as they come out',
  allIssues: 'All issues, and new ones as they come out',
  wholeSeries: 'The whole series',
  chooseVolumes: 'Choose volumes',
  issueRange: 'Issue range',
  from: 'From issue',
  to: 'To issue (empty = all after)',
  inProgress: 'In progress: chapters {from}–{to}',
  volume: 'Vol. {volume}',
  requested: 'Requested {title}.',
  failed: 'Something went wrong while requesting {title}.',
  nothing: 'Everything here is already requested.',
});

export interface SerialRequestModalProps {
  type: 'manga' | 'comic';
  seriesId: number;
  title: string;
  /** Manga: the volume numbers, in order; `null` when the series has no volumes. */
  volumes?: string[] | null;
  /** Manga: chapters after the last volume. */
  loose?: { from: number; to: number } | null;
  requests?: SerialRequestInfo[];
  onComplete: () => void;
  onCancel: () => void;
}

type Choice = 'all' | 'chosen' | 'range';

const SerialRequestModalContent = ({
  type,
  seriesId,
  title,
  volumes,
  loose,
  requests,
  onComplete,
  onCancel,
}: SerialRequestModalProps) => {
  const intl = useIntl();
  const { addToast } = useToasts();
  const taken = takenUnits(requests);
  const openVolumes = (volumes ?? []).filter((volume) => !taken.has(volume));
  const [choice, setChoice] = useState<Choice>('all');
  const [chosen, setChosen] = useState<string[]>([]);
  const [withLoose, setWithLoose] = useState(false);
  const [range, setRange] = useState({ from: '', to: '' });
  const [busy, setBusy] = useState(false);
  const hasVolumes = type === 'manga' && !!volumes?.length;

  const body = () => {
    if (choice === 'chosen') {
      return {
        ...toRequestUnits(chosen, volumes ?? []),
        isLoose: withLoose,
      };
    }
    if (choice === 'range') {
      return {
        fromUnit: range.from.trim(),
        toUnit: range.to.trim() || null,
      };
    }
    return { isLoose: hasVolumes && !!loose };
  };

  const canSubmit =
    !busy &&
    !taken.all &&
    (choice === 'all' ||
      (choice === 'chosen' && (chosen.length > 0 || withLoose)) ||
      (choice === 'range' && !!range.from.trim()));

  const submit = async () => {
    setBusy(true);
    try {
      await axios.post(
        `/api/v1/${type === 'manga' ? 'manga' : 'comics'}/request`,
        { seriesId, ...body() }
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

  const option = (value: Choice, label: string) => (
    <label className="flex items-center space-x-2">
      <input
        type="radio"
        name="serial-request-choice"
        checked={choice === value}
        onChange={() => setChoice(value)}
      />
      <span>{label}</span>
    </label>
  );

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
      {taken.all ? (
        <p>{intl.formatMessage(messages.nothing)}</p>
      ) : (
        <div className="space-y-3" data-testid="serial-request-modal">
          {option(
            'all',
            intl.formatMessage(
              type === 'comic'
                ? messages.allIssues
                : hasVolumes
                  ? messages.allVolumes
                  : messages.wholeSeries
            )
          )}
          {hasVolumes &&
            option('chosen', intl.formatMessage(messages.chooseVolumes))}
          {type === 'comic' &&
            option('range', intl.formatMessage(messages.issueRange))}
          {choice === 'chosen' && (
            <div className="ml-6 space-y-2">
              <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
                {openVolumes.map((volume) => (
                  <label key={volume} className="flex items-center space-x-1">
                    <input
                      type="checkbox"
                      checked={chosen.includes(volume)}
                      onChange={() =>
                        setChosen(
                          chosen.includes(volume)
                            ? chosen.filter((unit) => unit !== volume)
                            : [...chosen, volume]
                        )
                      }
                    />
                    <span className="text-sm">
                      {intl.formatMessage(messages.volume, { volume })}
                    </span>
                  </label>
                ))}
              </div>
              {loose && !taken.loose && (
                <label className="flex items-center space-x-2">
                  <input
                    type="checkbox"
                    checked={withLoose}
                    onChange={() => setWithLoose(!withLoose)}
                  />
                  <span>{intl.formatMessage(messages.inProgress, loose)}</span>
                </label>
              )}
            </div>
          )}
          {choice === 'range' && (
            <div className="ml-6 grid grid-cols-2 gap-2">
              <label className="flex flex-col text-sm">
                {intl.formatMessage(messages.from)}
                <input
                  type="text"
                  value={range.from}
                  onChange={(e) => setRange({ ...range, from: e.target.value })}
                />
              </label>
              <label className="flex flex-col text-sm">
                {intl.formatMessage(messages.to)}
                <input
                  type="text"
                  value={range.to}
                  onChange={(e) => setRange({ ...range, to: e.target.value })}
                />
              </label>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
};

/** Request a manga or comic series (fork, design §8.7): all + future, chosen volumes, an issue range. */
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
