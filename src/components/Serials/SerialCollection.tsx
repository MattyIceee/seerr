import BookQuotaDisplay from '@app/components/Books/BookRequestModal/BookQuotaDisplay';
import Alert from '@app/components/Common/Alert';
import Badge from '@app/components/Common/Badge';
import Button from '@app/components/Common/Button';
import CachedImage from '@app/components/Common/CachedImage';
import LoadingSpinner from '@app/components/Common/LoadingSpinner';
import Modal from '@app/components/Common/Modal';
import PageTitle from '@app/components/Common/PageTitle';
import SerialCard from '@app/components/Serials/SerialCard';
import { Toggle } from '@app/components/Serials/SerialRequestModal';
import {
  collectionGroups,
  collectionPath,
  collectionStatus,
  memberOpen,
  memberTitle,
  type CollectionGroup,
  type CollectionMember,
} from '@app/components/Serials/collection';
import { cardImage, cardYear } from '@app/components/Serials/serials';
import Slider from '@app/components/Slider';
import TitleCard from '@app/components/TitleCard';
import useSettings from '@app/hooks/useSettings';
import useToasts from '@app/hooks/useToasts';
import { useUser } from '@app/hooks/useUser';
import globalMessages from '@app/i18n/globalMessages';
import ErrorPage from '@app/pages/_error';
import defineMessages from '@app/utils/defineMessages';
import { Transition } from '@headlessui/react';
import { ArrowDownTrayIcon } from '@heroicons/react/24/outline';
import type { BookQuotaResponse } from '@server/books/interfaces/book';
import {
  autoApprovesSerial,
  canRequestSerial,
} from '@server/books/lib/permissionsExt';
import { MediaStatus } from '@server/constants/media';
import type { CollectionSection } from '@server/serials/api/scriptorium';
import type {
  CollectionRequestResult,
  SerialCollection,
} from '@server/serials/lib/collection';
import axios from 'axios';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { Fragment, useState } from 'react';
import { useIntl } from 'react-intl';
import useSWR from 'swr';

const messages = defineMessages('components.Serials.SerialCollection', {
  partOf: 'Part of the {name} collection',
  overview: 'Overview',
  series: 'Series',
  seriesCount: '{count, plural, one {# series} other {# series}}',
  truncated: 'showing {shown} of {total}',
  requestCollection: 'Request Collection',
  requestTitle: 'Request Collection',
  requestadmin: 'These requests will be approved automatically.',
  requestButton: 'Request {count, plural, one {# series} other {# series}}',
  requesting: 'Requesting…',
  selectSeries: 'Select Series',
  nothing: 'Every series here is already requested.',
  requested:
    'Requested {count, plural, one {# series} other {# series}} from {name}.',
  partlyFailed:
    '{count, plural, one {# series} other {# series}} could not be requested.',
  failed: 'Something went wrong while requesting {name}.',
  relation_root: 'First',
  relation_volume: 'Volume',
  relation_continuation: 'Continuation',
  section_manga: 'Manga',
  section_novel: 'Light Novels',
  section_artbook: 'Art Books',
  count_manga: '{count, plural, one {# manga} other {# manga}}',
  count_novel: '{count, plural, one {# light novel} other {# light novels}}',
  count_artbook: '{count, plural, one {# art book} other {# art books}}',
  mainStory: 'Main story',
});

const SECTION_HEADINGS: Record<CollectionSection, keyof typeof messages> = {
  manga: 'section_manga',
  novel: 'section_novel',
  artbook: 'section_artbook',
};

const SECTION_COUNTS: Record<CollectionSection, keyof typeof messages> = {
  manga: 'count_manga',
  novel: 'count_novel',
  artbook: 'count_artbook',
};

type SerialType = 'manga' | 'comic';

const apiBase = (type: SerialType) =>
  `/api/v1/${type === 'manga' ? 'manga' : 'comics'}`;

const useCollection = (type: SerialType, seriesId: number | null) => {
  const { currentSettings } = useSettings();
  const enabled =
    type === 'manga'
      ? currentSettings.mangaEnabled
      : currentSettings.comicsEnabled;
  return useSWR<SerialCollection>(
    enabled && seriesId
      ? `${apiBase(type)}/series/${seriesId}/collection`
      : null,
    { shouldRetryOnError: false }
  );
};

/** The root's cover, else the first member that has one. */
const collectionImage = (members: CollectionMember[]) =>
  members.map((member) => cardImage(member.series)).find(Boolean) ?? null;

/**
 * Movie pages' "Part of…" card (fork, catalog plan §6): shown on a manga or comic series page only when scriptorium
 * puts the series in a collection.
 */
export const SerialCollectionCard = ({
  type,
  seriesId,
}: {
  type: SerialType;
  seriesId: number;
}) => {
  const intl = useIntl();
  const { data } = useCollection(type, seriesId);
  if (!data || data.members.length < 2) {
    return null;
  }
  const image = collectionImage(data.members);
  const shelves = collectionGroups(data.members)
    .filter((group) => group.section)
    .map((group) =>
      intl.formatMessage(
        messages[SECTION_COUNTS[group.section as CollectionSection]],
        { count: group.members.length }
      )
    );
  return (
    <div className="mb-6" data-testid="serial-collection-card">
      <Link href={collectionPath(type, data.rootId)}>
        <div className="group relative z-0 scale-100 transform-gpu cursor-pointer overflow-hidden rounded-lg bg-gray-800 bg-cover bg-center shadow-md ring-1 ring-gray-700 transition duration-300 hover:scale-105 hover:ring-gray-500">
          {image && (
            <div className="absolute inset-0 z-0">
              <CachedImage
                type="serial"
                src={image}
                alt=""
                style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                fill
              />
              <div
                className="absolute inset-0"
                style={{
                  backgroundImage:
                    'linear-gradient(180deg, rgba(31, 41, 55, 0.47) 0%, rgba(31, 41, 55, 0.80) 100%)',
                }}
              />
            </div>
          )}
          <div className="relative z-10 flex h-full items-center justify-between p-4 text-gray-200 transition duration-300 group-hover:text-white">
            <div>
              <div>
                {intl.formatMessage(messages.partOf, { name: data.name })}
              </div>
              {shelves.length > 1 && (
                <div
                  className="text-sm text-gray-300"
                  data-testid="serial-collection-card-sections"
                >
                  {shelves.join(' · ')}
                </div>
              )}
            </div>
            <Button buttonSize="sm">
              {intl.formatMessage(globalMessages.view)}
            </Button>
          </div>
        </div>
      </Link>
    </div>
  );
};

const STATUS_BADGES: Partial<
  Record<
    MediaStatus,
    {
      type: 'warning' | 'primary' | 'success';
      message: keyof typeof globalMessages;
    }
  >
> = {
  [MediaStatus.PENDING]: { type: 'warning', message: 'requested' },
  [MediaStatus.PARTIALLY_AVAILABLE]: {
    type: 'success',
    message: 'partiallyavailable',
  },
  [MediaStatus.AVAILABLE]: { type: 'success', message: 'available' },
};

const MemberBadge = ({ member }: { member: CollectionMember }) => {
  const intl = useIntl();
  const info = member.mediaInfo;
  if (memberOpen(info)) {
    return <Badge>{intl.formatMessage(globalMessages.notrequested)}</Badge>;
  }
  const badge =
    info?.status === MediaStatus.AVAILABLE
      ? STATUS_BADGES[MediaStatus.AVAILABLE]
      : info?.status === MediaStatus.PARTIALLY_AVAILABLE
        ? STATUS_BADGES[MediaStatus.PARTIALLY_AVAILABLE]
        : STATUS_BADGES[MediaStatus.PENDING];
  return badge ? (
    <Badge badgeType={badge.type}>
      {intl.formatMessage(globalMessages[badge.message])}
    </Badge>
  ) : null;
};

/** The small line under a member: "Main story" for a manga's main line; comics keep their relation (volume,
 * continuation). Manga relations aren't shown: they read relative to whichever neighbour the walk came from. */
const useMemberNote = () => {
  const intl = useIntl();
  return (member: CollectionMember): string | undefined => {
    if (member.series.mediaType === 'manga') {
      return member.mainLine
        ? intl.formatMessage(messages.mainStory)
        : undefined;
    }
    const key = `relation_${member.relation}` as keyof typeof messages;
    return messages[key] ? intl.formatMessage(messages[key]) : member.relation;
  };
};

/** A group's heading: its section, or "Series" for comics. */
const useGroupHeading = () => {
  const intl = useIntl();
  return (group: CollectionGroup) =>
    intl.formatMessage(
      group.section
        ? messages[SECTION_HEADINGS[group.section]]
        : messages.series
    );
};

const cell =
  'whitespace-nowrap px-1 py-4 text-sm leading-5 text-gray-100 md:px-6';
const headCell =
  'bg-gray-700/80 py-3 text-left text-xs font-medium uppercase leading-4 tracking-wider text-gray-200 md:px-6';

/**
 * "Request Collection" (upstream's collection request modal): one whole-series request per member not yet requested,
 * each with a switch; the book quota covers them all or none.
 */
const CollectionRequestModalContent = ({
  type,
  collection,
  onComplete,
  onCancel,
}: {
  type: SerialType;
  collection: SerialCollection;
  onComplete: () => void;
  onCancel: () => void;
}) => {
  const intl = useIntl();
  const { addToast } = useToasts();
  const { user } = useUser();
  const memberNote = useMemberNote();
  const groupHeading = useGroupHeading();
  const groups = collectionGroups(collection.members);
  const open = collection.members
    .filter((member) => memberOpen(member.mediaInfo))
    .map((member) => member.series.id);
  const [chosen, setChosen] = useState<number[]>(open);
  const [busy, setBusy] = useState(false);
  const { data: quota } = useSWR<BookQuotaResponse>('/api/v1/book/quota', {
    revalidateOnMount: true,
  });
  const autoApprove = !!user && autoApprovesSerial(user, type);
  const overQuota =
    quota?.remaining !== undefined && chosen.length > quota.remaining;

  const toggle = (id: number) =>
    setChosen(
      chosen.includes(id)
        ? chosen.filter((other) => other !== id)
        : [...chosen, id]
    );

  const submit = async () => {
    setBusy(true);
    try {
      const { data } = await axios.post<CollectionRequestResult>(
        `${apiBase(type)}/series/${collection.rootId}/collection/request`,
        { seriesIds: chosen }
      );
      if (data.requested.length > 0) {
        addToast(
          intl.formatMessage(messages.requested, {
            count: data.requested.length,
            name: collection.name,
          }),
          { appearance: 'success', autoDismiss: true }
        );
      }
      if (data.failed.length > 0) {
        addToast(
          intl.formatMessage(messages.partlyFailed, {
            count: data.failed.length,
          }),
          { appearance: 'error', autoDismiss: true }
        );
      }
      onComplete();
    } catch {
      addToast(intl.formatMessage(messages.failed, { name: collection.name }), {
        appearance: 'error',
        autoDismiss: true,
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={intl.formatMessage(messages.requestTitle)}
      subTitle={collection.name}
      backgroundClickable
      onCancel={onCancel}
      onOk={() => submit()}
      okDisabled={busy || chosen.length === 0 || overQuota}
      okText={
        busy
          ? intl.formatMessage(messages.requesting)
          : chosen.length === 0
            ? intl.formatMessage(messages.selectSeries)
            : intl.formatMessage(messages.requestButton, {
                count: chosen.length,
              })
      }
      okButtonType="primary"
    >
      {autoApprove && open.length > 0 && (
        <div className="mt-6">
          <Alert
            title={intl.formatMessage(messages.requestadmin)}
            type="info"
          />
        </div>
      )}
      {(quota?.limit ?? 0) > 0 && open.length > 0 && (
        <BookQuotaDisplay quota={quota} />
      )}
      {open.length === 0 ? (
        <p>{intl.formatMessage(messages.nothing)}</p>
      ) : (
        <div className="-mx-4 sm:mx-0">
          <div
            className="max-h-[60vh] overflow-y-auto border border-gray-700 shadow backdrop-blur sm:rounded-lg"
            data-testid="serial-collection-request"
          >
            <table className="min-w-full">
              <thead className="sticky top-0 z-10">
                <tr>
                  <th className="w-16 bg-gray-700/80 px-4 py-3" />
                  <th className={`${headCell} px-1`}>
                    {intl.formatMessage(messages.series)}
                  </th>
                  <th className={`${headCell} px-2`}>
                    {intl.formatMessage(globalMessages.status)}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-700">
                {groups.map((group) => (
                  <Fragment key={group.section ?? 'series'}>
                    {groups.length > 1 && (
                      <tr data-testid="serial-collection-request-section">
                        <th colSpan={3} className={`${headCell} px-4`}>
                          {groupHeading(group)}
                        </th>
                      </tr>
                    )}
                    {group.members.map((member) => {
                      const id = member.series.id;
                      const isOpen = open.includes(id);
                      const title = memberTitle(member);
                      const year = cardYear(member.series);
                      const note = memberNote(member);
                      return (
                        <tr key={id}>
                          <td className="whitespace-nowrap px-4 py-4">
                            <Toggle
                              checked={!isOpen || chosen.includes(id)}
                              disabled={!isOpen}
                              label={title}
                              onChange={() => toggle(id)}
                            />
                          </td>
                          <td className={cell}>
                            <div className="font-medium">
                              {title}
                              {year != null &&
                              member.series.mediaType === 'manga'
                                ? ` (${year})`
                                : ''}
                            </div>
                            {note && (
                              <div className="text-xs text-gray-400">
                                {note}
                              </div>
                            )}
                          </td>
                          <td className={cell}>
                            <MemberBadge member={member} />
                          </td>
                        </tr>
                      );
                    })}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </Modal>
  );
};

const CollectionRequestModal = ({
  show,
  ...props
}: Parameters<typeof CollectionRequestModalContent>[0] & { show: boolean }) => (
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
    {show && <CollectionRequestModalContent {...props} />}
  </Transition>
);

/** `/manga/collection/[seriesId]` and `/comics/collection/[seriesId]` (fork): upstream's `CollectionDetails`. */
const SerialCollectionDetails = ({ type }: { type: SerialType }) => {
  const intl = useIntl();
  const router = useRouter();
  const { user } = useUser();
  const raw = Number(router.query.seriesId);
  const seriesId = Number.isInteger(raw) && raw > 0 ? raw : null;
  const { data, error, mutate } = useCollection(type, seriesId);
  const [requesting, setRequesting] = useState(false);
  const groupHeading = useGroupHeading();

  if (!seriesId) {
    return <ErrorPage statusCode={404} />;
  }
  if (!data && !error) {
    return <LoadingSpinner />;
  }
  if (!data) {
    return <ErrorPage statusCode={404} />;
  }

  const status = collectionStatus(data.members);
  const badge = STATUS_BADGES[status];
  const canRequest =
    !!user &&
    canRequestSerial(user, type) &&
    data.members.some((member) => memberOpen(member.mediaInfo));
  const attributes = [
    intl.formatMessage(messages.seriesCount, { count: data.totalMembers }),
    data.truncated
      ? intl.formatMessage(messages.truncated, {
          shown: data.members.length,
          total: data.totalMembers,
        })
      : '',
  ].filter(Boolean);
  const image = collectionImage(data.members);
  const groups = collectionGroups(data.members);

  return (
    <div
      className="media-page"
      style={{ height: 493 }}
      data-testid="serial-collection"
    >
      <PageTitle title={data.name} />
      <CollectionRequestModal
        show={requesting}
        type={type}
        collection={data}
        onComplete={() => {
          setRequesting(false);
          mutate();
        }}
        onCancel={() => setRequesting(false)}
      />
      <div className="media-header">
        <div className="media-poster">
          <CachedImage
            type="serial"
            src={image || '/images/seerr_poster_not_found.png'}
            alt=""
            sizes="100vw"
            style={{ width: '100%', height: 'auto' }}
            width={600}
            height={900}
            priority
          />
        </div>
        <div className="media-title">
          {badge && (
            <div className="media-status">
              <Badge badgeType={badge.type}>
                {intl.formatMessage(globalMessages[badge.message])}
              </Badge>
            </div>
          )}
          <h1>{data.name}</h1>
          <span className="media-attributes">{attributes.join(' | ')}</span>
        </div>
        {canRequest && (
          <div className="media-actions">
            <Button buttonType="primary" onClick={() => setRequesting(true)}>
              <ArrowDownTrayIcon />
              <span>{intl.formatMessage(messages.requestCollection)}</span>
            </Button>
          </div>
        )}
      </div>
      {data.overview && (
        <div className="media-overview">
          <div className="flex-1">
            <h2>{intl.formatMessage(messages.overview)}</h2>
            {/* Text only: descriptions can carry markup, which is never rendered as HTML. */}
            <p className="whitespace-pre-line">
              {data.overview.replace(/<[^>]*>/g, ' ').trim()}
            </p>
          </div>
        </div>
      )}
      {groups.map((group) => (
        <Fragment key={group.section ?? 'series'}>
          <div className="slider-header">
            <div className="slider-title">
              <span>{groupHeading(group)}</span>
            </div>
          </div>
          <Slider
            sliderKey={`${type}-collection-${group.section ?? 'series'}`}
            isLoading={false}
            isEmpty={group.members.length === 0}
            placeholder={<TitleCard.Placeholder />}
            items={group.members.map((member) => (
              <SerialCard
                key={`${member.series.mediaType}-${member.series.id}`}
                item={member.series}
                note={
                  member.series.mediaType === 'manga' && member.mainLine
                    ? intl.formatMessage(messages.mainStory)
                    : undefined
                }
              />
            ))}
          />
        </Fragment>
      ))}
      <div className="extra-bottom-space relative" />
    </div>
  );
};

export default SerialCollectionDetails;
