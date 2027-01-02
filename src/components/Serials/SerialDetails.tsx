import Badge from '@app/components/Common/Badge';
import Button from '@app/components/Common/Button';
import CachedImage from '@app/components/Common/CachedImage';
import LoadingSpinner from '@app/components/Common/LoadingSpinner';
import PageTitle from '@app/components/Common/PageTitle';
import Tag from '@app/components/Common/Tag';
import Tooltip from '@app/components/Common/Tooltip';
import IssueModal from '@app/components/IssueModal';
import SerialCard from '@app/components/Serials/SerialCard';
import { SerialCollectionCard } from '@app/components/Serials/SerialCollection';
import SerialEditions, {
  useSerialEditions,
} from '@app/components/Serials/SerialEditions';
import SerialManageSlideOver from '@app/components/Serials/SerialManageSlideOver';
import SerialRequestModal from '@app/components/Serials/SerialRequestModal';
import SourceRatings from '@app/components/Serials/SourceRatings';
import { takenUnits } from '@app/components/Serials/requestUnits';
import {
  chapterRows,
  isIssueReleased,
  mangaCoverUrl,
  type ComicCardItem,
  type MangaCardItem,
  type SerialCardItem,
} from '@app/components/Serials/serials';
import Slider from '@app/components/Slider';
import TitleCard from '@app/components/TitleCard';
import useSettings from '@app/hooks/useSettings';
import { Permission, useUser } from '@app/hooks/useUser';
import globalMessages from '@app/i18n/globalMessages';
import ErrorPage from '@app/pages/_error';
import defineMessages from '@app/utils/defineMessages';
import {
  ArrowDownTrayIcon,
  BookOpenIcon,
  ChevronDownIcon,
} from '@heroicons/react/24/outline';
import {
  CheckCircleIcon,
  CogIcon,
  ExclamationTriangleIcon,
} from '@heroicons/react/24/solid';
import { canRequestSerial } from '@server/books/lib/permissionsExt';
import { IssueStatus } from '@server/constants/issue';
import { MediaStatus } from '@server/constants/media';
import type {
  ComicIssueList,
  ComicSeries,
  MangaChapterTitle,
  MangaSeries,
  MangaVolumeMap,
} from '@server/serials/api/scriptorium';
import type { SerialMediaInfo } from '@server/serials/lib/mediaInfo';
import axios from 'axios';
import { useRouter } from 'next/router';
import { useState, type ReactNode } from 'react';
import { useIntl } from 'react-intl';
import useSWR from 'swr';

const messages = defineMessages('components.Serials.SerialDetails', {
  overview: 'Overview',
  recommendations: 'Recommendations',
  relatedSeries: 'Related Series',
  fromCreators: 'More from the Creators',
  manageManga: 'Manage Manga',
  reportissue: 'Report an Issue',
  manageComic: 'Manage Comic',
  overviewunavailable: 'Overview unavailable.',
  status: 'Status',
  format: 'Format',
  year: 'First published',
  years: 'Published',
  volumes: 'Volumes',
  chapters: 'Chapters',
  volumeCount: '{count, plural, one {# volume} other {# volumes}}',
  chapterCount: '{count, plural, one {# chapter} other {# chapters}}',
  issueCount: '{count, plural, one {# issue} other {# issues}}',
  publishers: 'Publishers',
  publisher: 'Publisher',
  imprint: 'Imprint',
  issues: 'Issues',
  volume: 'Volume {volume}',
  tbdVolume: 'TBD volume',
  issueNumber: 'Issue #{number}',
  tbd: 'TBD',
  chapterNumber: 'Chapter {number}',
  showChapters: 'Show chapters',
  wholeSeries: 'Whole series',
  volumesUnavailable: 'The volume list is not available right now.',
  issuesUnavailable: 'The issue list is not available right now.',
  jpDate: 'Japan: {date}',
  enDate: 'English: {date}',
  issue: '#{number}',
  request: 'Request',
  requestMore: 'Request More',
});

/** Text only: ComicVine and MangaBaka descriptions can carry markup, which is never rendered as HTML. */
const plainText = (text?: string | null) =>
  text
    ?.replace(/<[^>]*>/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .trim() || null;

const Fact = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="media-fact">
    <span>{label}</span>
    <span className="media-fact-value">{children}</span>
  </div>
);

interface LayoutProps {
  title: string;
  /** A wide image blurred behind the header, like TV's backdrop (manga and light novels only). */
  backdrop?: string | null;
  status?: ReactNode;
  actions?: ReactNode;
  year?: number | null;
  image?: string | null;
  attributes: string[];
  tagline?: string | null;
  description?: string | null;
  tags: string[];
  facts: ReactNode;
  /** Above the facts, like a movie's "Part of…" collection card. */
  aside?: ReactNode;
  children: ReactNode;
  /** Below the overview, like TV's Recommendations and Similar sliders. */
  footer?: ReactNode;
}

const DetailLayout = ({
  title,
  backdrop,
  status,
  actions,
  year,
  image,
  attributes,
  tagline,
  description,
  tags,
  facts,
  aside,
  children,
  footer,
}: LayoutProps) => {
  const intl = useIntl();
  const text = plainText(description);
  return (
    // A fixed height like TvDetails: the backdrop covers the header only, however long the volume list is.
    <div
      className="media-page"
      style={{ height: 493 }}
      data-testid="serial-details"
    >
      {backdrop && (
        <div className="media-page-bg-image" data-testid="serial-backdrop">
          <CachedImage
            type="serial"
            alt=""
            src={backdrop}
            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
            fill
            priority
          />
          <div
            className="absolute inset-0"
            style={{
              backgroundImage:
                'linear-gradient(180deg, rgba(17, 24, 39, 0.47) 0%, rgba(17, 24, 39, 1) 100%)',
            }}
          />
        </div>
      )}
      <PageTitle title={title} />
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
          {status && <div className="media-status">{status}</div>}
          <h1 data-testid="media-title">
            {title}{' '}
            {year != null && <span className="media-year">({year})</span>}
          </h1>
          <span className="media-attributes">
            {attributes.filter(Boolean).join(' | ')}
          </span>
        </div>
        {actions && <div className="media-actions">{actions}</div>}
      </div>
      <div className="media-overview">
        <div className="media-overview-left">
          {tagline && <div className="tagline">{tagline}</div>}
          <h2>{intl.formatMessage(messages.overview)}</h2>
          <p className="whitespace-pre-line">
            {text ?? intl.formatMessage(messages.overviewunavailable)}
          </p>
          {tags.length > 0 && (
            <div className="mt-6">
              {tags.map((tag) => (
                <span key={tag} className="mb-2 mr-2 inline-flex last:mr-0">
                  <Tag>{tag}</Tag>
                </span>
              ))}
            </div>
          )}
          <div className="mt-6">{children}</div>
        </div>
        <div className="media-overview-right">
          {aside}
          <div className="media-facts">{facts}</div>
        </div>
      </div>
      {footer}
      <div className="extra-bottom-space relative" />
    </div>
  );
};

const errorStatus = (error: unknown) =>
  (axios.isAxiosError(error) && error.response?.status) || 500;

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
  [MediaStatus.PROCESSING]: { type: 'primary', message: 'processing' },
  [MediaStatus.PARTIALLY_AVAILABLE]: {
    type: 'success',
    message: 'partiallyavailable',
  },
  [MediaStatus.AVAILABLE]: { type: 'success', message: 'available' },
};

/** The series' status in Seerr, or a pending badge while only pending requests exist. */
const SerialStatus = ({ mediaInfo }: { mediaInfo?: SerialMediaInfo }) => {
  const intl = useIntl();
  if (!mediaInfo) {
    return null;
  }
  const status =
    mediaInfo.status === MediaStatus.UNKNOWN && mediaInfo.requests.length
      ? MediaStatus.PENDING
      : (mediaInfo.status as MediaStatus);
  const badge = STATUS_BADGES[status];
  return badge ? (
    <Badge badgeType={badge.type}>
      {intl.formatMessage(globalMessages[badge.message])}
    </Badge>
  ) : null;
};

const RequestButton = ({
  type,
  mediaInfo,
  hasEditions,
  onClick,
}: {
  type: 'manga' | 'comic';
  mediaInfo?: SerialMediaInfo;
  /** Collected editions can still be requested once the Standard edition is all requested. */
  hasEditions?: boolean;
  onClick: () => void;
}) => {
  const intl = useIntl();
  const { user } = useUser();
  if (!user || !canRequestSerial(user, type)) {
    return null;
  }
  const taken = takenUnits(mediaInfo?.requests, mediaInfo?.units);
  if (taken.all && !hasEditions) {
    return null;
  }
  return (
    <Button buttonType="primary" onClick={onClick}>
      <ArrowDownTrayIcon />
      <span>
        {intl.formatMessage(
          mediaInfo?.requests.length ? messages.requestMore : messages.request
        )}
      </span>
    </Button>
  );
};

/** A detail page slider of series cards (TV's Recommendations/Similar); nothing while it is empty or failed. */
const SeriesSlider = ({
  title,
  sliderKey,
  items,
}: {
  title: string;
  sliderKey: string;
  items?: SerialCardItem[];
}) =>
  items && items.length > 0 ? (
    <>
      <div className="slider-header">
        <div className="slider-title">
          <span>{title}</span>
        </div>
      </div>
      <Slider
        sliderKey={sliderKey}
        isLoading={false}
        isEmpty={false}
        placeholder={<TitleCard.Placeholder />}
        items={items.slice(0, 20).map((item) => (
          <SerialCard key={`${item.mediaType}-${item.id}`} item={item} />
        ))}
      />
    </>
  ) : null;

/** TV's Report an Issue button, once Kavita holds some of the series. */
const ReportIssueButton = ({
  type,
  seriesId,
  mediaInfo,
}: {
  type: 'manga' | 'comic';
  seriesId: number;
  mediaInfo?: SerialMediaInfo;
}) => {
  const intl = useIntl();
  const { hasPermission } = useUser();
  const [show, setShow] = useState(false);
  if (
    !(
      mediaInfo?.status === MediaStatus.AVAILABLE ||
      mediaInfo?.status === MediaStatus.PARTIALLY_AVAILABLE
    ) ||
    !hasPermission([Permission.CREATE_ISSUES, Permission.MANAGE_ISSUES], {
      type: 'or',
    })
  ) {
    return null;
  }
  return (
    <>
      <Tooltip content={intl.formatMessage(messages.reportissue)}>
        <Button
          buttonType="warning"
          onClick={() => setShow(true)}
          className="ml-2 first:ml-0"
        >
          <ExclamationTriangleIcon />
        </Button>
      </Tooltip>
      <IssueModal
        show={show}
        mediaType={type}
        seriesId={seriesId}
        onCancel={() => setShow(false)}
      />
    </>
  );
};

/** TV's gear button and Manage panel, for admins once Seerr has the series (a request or a Kavita scan). */
const ManageButton = ({
  type,
  title,
  mediaInfo,
  revalidate,
}: {
  type: 'manga' | 'comic';
  title: string;
  mediaInfo?: SerialMediaInfo;
  revalidate: () => void;
}) => {
  const intl = useIntl();
  const { hasPermission } = useUser();
  const [show, setShow] = useState(false);
  if (!hasPermission(Permission.MANAGE_REQUESTS) || !mediaInfo) {
    return null;
  }
  const openIssues =
    hasPermission([Permission.MANAGE_ISSUES, Permission.VIEW_ISSUES], {
      type: 'or',
    }) &&
    (mediaInfo.issues ?? []).some((issue) => issue.status === IssueStatus.OPEN);
  return (
    <>
      <Tooltip
        content={intl.formatMessage(
          type === 'manga' ? messages.manageManga : messages.manageComic
        )}
      >
        <Button
          buttonType="ghost"
          onClick={() => setShow(true)}
          className="relative ml-2 first:ml-0"
        >
          <CogIcon className="!mr-0" />
          {openIssues && (
            <>
              <div className="absolute -right-1 -top-1 h-3 w-3 rounded-full bg-red-600" />
              <div className="absolute -right-1 -top-1 h-3 w-3 animate-ping rounded-full bg-red-600" />
            </>
          )}
        </Button>
      </Tooltip>
      <SerialManageSlideOver
        type={type}
        show={show}
        title={title}
        mediaInfo={mediaInfo}
        onClose={() => setShow(false)}
        revalidate={revalidate}
      />
    </>
  );
};

const capitalize = (value?: string | null) =>
  value ? value.charAt(0).toUpperCase() + value.slice(1) : '';

/** A stored date ("2023-11-03", "2023-11", "2023") the way TV's facts show dates. */
const useFormatDate = () => {
  const intl = useIntl();
  return (date: string) => {
    const parts = date.split('-').map(Number);
    if (!date || parts.some(Number.isNaN)) {
      return date;
    }
    const [year, month, day] = parts;
    return intl.formatDate(Date.UTC(year, (month ?? 1) - 1, day ?? 1), {
      year: 'numeric',
      month: month ? 'short' : undefined,
      day: day ? 'numeric' : undefined,
      timeZone: 'UTC',
    });
  };
};

const useSeriesId = () => {
  const router = useRouter();
  const raw = Number(router.query.seriesId);
  return Number.isInteger(raw) && raw > 0 ? raw : null;
};

/** A volume tile: a generic book mark, the volume, its chapter count and range, a release date. */
const VolumeTile = ({
  title,
  chapters,
  titles,
  extras,
  date,
  muted,
  available,
}: {
  title: string;
  chapters?: [number, number] | null;
  titles?: MangaChapterTitle[];
  extras?: number[];
  date?: string;
  muted?: boolean;
  available?: boolean;
}) => {
  const intl = useIntl();
  const [open, setOpen] = useState(false);
  return (
    <li
      className={`rounded-lg text-sm ${open ? 'col-span-full' : ''} ${
        muted
          ? 'border border-dashed border-gray-600 bg-gray-800/50'
          : 'bg-gray-800 ring-1 ring-gray-700'
      }`}
    >
      <button
        type="button"
        className="flex w-full items-center space-x-3 px-3 py-3 text-left disabled:cursor-default"
        aria-expanded={open}
        aria-label={`${title}: ${intl.formatMessage(messages.showChapters)}`}
        disabled={!chapters}
        onClick={() => setOpen(!open)}
      >
        <BookOpenIcon className="h-8 w-8 flex-shrink-0 text-gray-500" />
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold text-white">{title}</div>
          {chapters && (
            <div className="text-gray-300">
              {intl.formatMessage(messages.chapterCount, {
                count: chapters[1] - chapters[0] + 1,
              })}{' '}
              <span className="text-gray-400">
                ({chapters[0]}–{chapters[1]})
              </span>
            </div>
          )}
          {date && <div className="text-xs text-gray-400">{date}</div>}
        </div>
        {available && (
          <CheckCircleIcon
            className="h-5 w-5 flex-shrink-0 text-green-500"
            aria-label={intl.formatMessage(globalMessages.available)}
            role="img"
          />
        )}
        {chapters && (
          <ChevronDownIcon
            className={`h-5 w-5 flex-shrink-0 text-gray-400 transition-transform ${
              open ? 'rotate-180' : ''
            }`}
          />
        )}
      </button>
      {open && chapters && (
        <ol
          className="divide-y divide-gray-700 border-t border-gray-700"
          data-testid="volume-chapters"
        >
          {chapterRows(chapters, titles, extras).map((row) => (
            <li key={row.chapter} className="flex px-3 py-2">
              <span className="w-12 flex-shrink-0 text-gray-400">
                {row.chapter}
              </span>
              <span className={row.title ? 'text-gray-200' : 'text-gray-500'}>
                {row.title ??
                  intl.formatMessage(messages.chapterNumber, {
                    number: row.chapter,
                  })}
              </span>
            </li>
          ))}
        </ol>
      )}
    </li>
  );
};

/** `/manga/[seriesId]` (fork): series facts and the volume map. */
export const MangaDetails = () => {
  const intl = useIntl();
  const formatDate = useFormatDate();
  const settings = useSettings();
  const id = useSeriesId();
  const enabled = settings.currentSettings.mangaEnabled;
  const { data, error, mutate } = useSWR<
    MangaSeries & { mediaInfo?: SerialMediaInfo }
  >(enabled && id ? `/api/v1/manga/series/${id}` : null);
  const [requesting, setRequesting] = useState(false);
  const { data: map, error: mapError } = useSWR<MangaVolumeMap>(
    enabled && id ? `/api/v1/manga/series/${id}/volumes` : null
  );
  const { data: related } = useSWR<{
    recommendations: MangaCardItem[];
    relations: { relation: string; series: MangaCardItem }[];
  }>(enabled && id ? `/api/v1/manga/series/${id}/related` : null);
  const editions = useSerialEditions('manga', id, enabled);

  if (!enabled || !id) {
    return <ErrorPage statusCode={404} />;
  }
  if (error) {
    return <ErrorPage statusCode={errorStatus(error)} />;
  }
  if (!data) {
    return <LoadingSpinner />;
  }
  const held = takenUnits([], data.mediaInfo?.units);

  const english = data.publishers?.filter((p) => p.language === 'en') ?? [];
  const volumes = map?.mode === 'volumes' ? map.volumes : [];

  return (
    <DetailLayout
      backdrop={data.bannerImage}
      status={<SerialStatus mediaInfo={data.mediaInfo} />}
      actions={
        <>
          <RequestButton
            type="manga"
            mediaInfo={data.mediaInfo}
            hasEditions={editions.editions.some(
              (edition) => edition.kind !== 'standard'
            )}
            onClick={() => setRequesting(true)}
          />
          <SerialRequestModal
            show={requesting}
            type="manga"
            seriesId={data.id}
            title={data.title}
            backdrop={data.bannerImage}
            thothKind={data.format === 'novel' ? 'novel' : 'manga'}
            units={volumes.map((volume) => ({
              unit: String(volume.volume),
              detail: volume.chapters
                ? `${volume.chapters[0]}–${volume.chapters[1]}`
                : null,
            }))}
            loose={map?.loose}
            requests={data.mediaInfo?.requests}
            held={data.mediaInfo?.units}
            editions={editions.editions}
            onComplete={() => {
              setRequesting(false);
              mutate();
            }}
            onCancel={() => setRequesting(false)}
          />
          <ReportIssueButton
            type="manga"
            seriesId={data.id}
            mediaInfo={data.mediaInfo}
          />
          <ManageButton
            type="manga"
            title={data.title}
            mediaInfo={data.mediaInfo}
            revalidate={() => mutate()}
          />
        </>
      }
      title={data.title}
      year={data.year}
      image={mangaCoverUrl(data.cover)}
      attributes={[capitalize(data.format), data.authors.join(', ')]}
      tagline={data.nativeTitle}
      description={data.description}
      tags={data.genres ?? []}
      aside={<SerialCollectionCard type="manga" seriesId={data.id} />}
      footer={
        <>
          <SeriesSlider
            title={intl.formatMessage(messages.recommendations)}
            sliderKey="manga-recommendations"
            items={related?.recommendations}
          />
          <SeriesSlider
            title={intl.formatMessage(messages.relatedSeries)}
            sliderKey="manga-related"
            items={[
              // A series can be related more than one way: one card each.
              ...new Map(
                (related?.relations ?? []).map(({ series }) => [
                  series.id,
                  series,
                ])
              ).values(),
            ]}
          />
        </>
      }
      facts={
        <>
          <SourceRatings ratings={data.sourceRatings} />
          <Fact label={intl.formatMessage(messages.status)}>
            {capitalize(data.status)}
          </Fact>
          <Fact label={intl.formatMessage(messages.format)}>
            {capitalize(data.format)}
          </Fact>
          {data.year != null && (
            <Fact label={intl.formatMessage(messages.year)}>{data.year}</Fact>
          )}
          {data.finalVolume != null && (
            <Fact label={intl.formatMessage(messages.volumes)}>
              {intl.formatMessage(messages.volumeCount, {
                count: data.finalVolume,
              })}
            </Fact>
          )}
          {data.totalChapters != null && (
            <Fact label={intl.formatMessage(messages.chapters)}>
              {intl.formatMessage(messages.chapterCount, {
                count: data.totalChapters,
              })}
            </Fact>
          )}
          {english.length > 0 && (
            <Fact label={intl.formatMessage(messages.publishers)}>
              {english.map((p) => p.name).join(', ')}
            </Fact>
          )}
        </>
      }
    >
      <h2>{intl.formatMessage(messages.volumes)}</h2>
      {mapError ? (
        <p className="text-gray-400">
          {intl.formatMessage(messages.volumesUnavailable)}
        </p>
      ) : !map ? (
        <LoadingSpinner />
      ) : map.volumes.length === 0 && !map.loose ? (
        // No volume map (none found, or none trustworthy): one bucket for the whole series, which is what a
        // request asks for.
        <ul className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          <VolumeTile
            title={intl.formatMessage(messages.wholeSeries)}
            chapters={data.totalChapters ? [1, data.totalChapters] : null}
            available={data.mediaInfo?.status === MediaStatus.AVAILABLE}
            muted
          />
        </ul>
      ) : (
        <>
          <ul
            className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4"
            data-testid="manga-volumes"
          >
            {map.volumes.map((volume) => (
              <VolumeTile
                key={volume.volume}
                title={intl.formatMessage(messages.volume, {
                  volume: volume.volume,
                })}
                chapters={volume.chapters}
                titles={volume.chapterTitles}
                extras={volume.extraChapters}
                available={held.available(String(volume.volume))}
                date={
                  volume.enDate
                    ? intl.formatMessage(messages.enDate, {
                        date: formatDate(volume.enDate),
                      })
                    : volume.jpDate
                      ? intl.formatMessage(messages.jpDate, {
                          date: formatDate(volume.jpDate),
                        })
                      : undefined
                }
              />
            ))}
            {map.loose && (
              <VolumeTile
                title={intl.formatMessage(messages.tbdVolume)}
                chapters={[map.loose.from, map.loose.to]}
                titles={map.looseChapterTitles}
                available={held.looseAvailable}
                muted
              />
            )}
          </ul>
        </>
      )}
      <SerialEditions {...editions} requests={data.mediaInfo?.requests} />
    </DetailLayout>
  );
};

/**
 * `/comics/[seriesId]` (fork): series facts, its issues and its collected editions (catalog plan §7).
 */
export const ComicDetails = () => {
  const intl = useIntl();
  const formatDate = useFormatDate();
  const settings = useSettings();
  const id = useSeriesId();
  const enabled = settings.currentSettings.comicsEnabled;
  const { data, error, mutate } = useSWR<
    ComicSeries & { mediaInfo?: SerialMediaInfo }
  >(enabled && id ? `/api/v1/comics/series/${id}` : null);
  const [requesting, setRequesting] = useState(false);
  const { data: issues, error: issuesError } = useSWR<ComicIssueList>(
    enabled && id ? `/api/v1/comics/series/${id}/issues` : null
  );
  const { data: related } = useSWR<{
    results: ComicCardItem[];
    fromCreators?: ComicCardItem[];
  }>(enabled && id ? `/api/v1/comics/series/${id}/related` : null);
  const editions = useSerialEditions('comic', id, enabled);

  if (!enabled || !id) {
    return <ErrorPage statusCode={404} />;
  }
  if (error) {
    return <ErrorPage statusCode={errorStatus(error)} />;
  }
  if (!data) {
    return <LoadingSpinner />;
  }

  // One row per issue number (a list can repeat a number for variants).
  const issueRows = [
    ...new Map(
      (issues?.issues ?? []).map((issue) => [
        issue.number,
        { unit: issue.number },
      ])
    ).values(),
  ];
  const years =
    data.yearBegan != null
      ? `${data.yearBegan}–${data.yearEnd ?? ''}`
      : undefined;

  return (
    <DetailLayout
      status={<SerialStatus mediaInfo={data.mediaInfo} />}
      actions={
        <>
          <RequestButton
            type="comic"
            mediaInfo={data.mediaInfo}
            hasEditions={editions.editions.length > 0}
            onClick={() => setRequesting(true)}
          />
          <SerialRequestModal
            show={requesting}
            type="comic"
            seriesId={data.cvId}
            title={data.displayName}
            units={issueRows}
            requests={data.mediaInfo?.requests}
            held={data.mediaInfo?.units}
            editions={editions.editions}
            onComplete={() => {
              setRequesting(false);
              mutate();
            }}
            onCancel={() => setRequesting(false)}
          />
          <ReportIssueButton
            type="comic"
            seriesId={data.cvId}
            mediaInfo={data.mediaInfo}
          />
          <ManageButton
            type="comic"
            title={data.displayName}
            mediaInfo={data.mediaInfo}
            revalidate={() => mutate()}
          />
        </>
      }
      title={data.displayName}
      image={data.image}
      attributes={[data.publisher ?? '', data.imprint ?? '']}
      description={data.description}
      tags={data.genres ?? []}
      aside={<SerialCollectionCard type="comic" seriesId={data.cvId} />}
      footer={
        <>
          <SeriesSlider
            title={intl.formatMessage(messages.relatedSeries)}
            sliderKey="comic-related"
            items={related?.results}
          />
          <SeriesSlider
            title={intl.formatMessage(messages.fromCreators)}
            sliderKey="comic-from-creators"
            items={related?.fromCreators}
          />
        </>
      }
      facts={
        <>
          <Fact label={intl.formatMessage(messages.status)}>
            {capitalize(data.status)}
          </Fact>
          {data.publisher && (
            <Fact label={intl.formatMessage(messages.publisher)}>
              {data.publisher}
            </Fact>
          )}
          {data.imprint && (
            <Fact label={intl.formatMessage(messages.imprint)}>
              {data.imprint}
            </Fact>
          )}
          {years && (
            <Fact label={intl.formatMessage(messages.years)}>{years}</Fact>
          )}
          {data.issueCount != null && (
            <Fact label={intl.formatMessage(messages.issues)}>
              {intl.formatMessage(messages.issueCount, {
                count: data.issueCount,
              })}
            </Fact>
          )}
        </>
      }
    >
      <h2>{intl.formatMessage(messages.issues)}</h2>
      {issuesError ? (
        <p className="text-gray-400">
          {intl.formatMessage(messages.issuesUnavailable)}
        </p>
      ) : !issues ? (
        <LoadingSpinner />
      ) : (
        <ul
          className="mt-2 divide-y divide-gray-700 rounded-md bg-gray-800 ring-1 ring-gray-700"
          data-testid="comic-issues"
        >
          {issues.issues.map((issue, index) => (
            <li
              key={`${issue.cvIssueId ?? issue.metronIssueId ?? index}`}
              className="flex items-baseline justify-between px-3 py-2 text-sm"
            >
              <span className="min-w-0 truncate">
                {issue.title ? (
                  <>
                    <span className="font-semibold text-white">
                      {intl.formatMessage(messages.issue, {
                        number: issue.number,
                      })}
                    </span>
                    <span className="ml-2 text-gray-300">{issue.title}</span>
                  </>
                ) : isIssueReleased(issue) ? (
                  <span className="font-semibold text-white">
                    {intl.formatMessage(messages.issueNumber, {
                      number: issue.number,
                    })}
                  </span>
                ) : (
                  <>
                    <span className="font-semibold text-white">
                      {intl.formatMessage(messages.issue, {
                        number: issue.number,
                      })}
                    </span>
                    <span className="ml-2 text-gray-500">
                      {intl.formatMessage(messages.tbd)}
                    </span>
                  </>
                )}
              </span>
              <span className="ml-2 shrink-0 text-xs text-gray-400">
                {formatDate(issue.storeDate ?? issue.coverDate ?? '')}
              </span>
            </li>
          ))}
        </ul>
      )}
      <SerialEditions {...editions} requests={data.mediaInfo?.requests} />
    </DetailLayout>
  );
};
