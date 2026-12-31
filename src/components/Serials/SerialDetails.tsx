import Badge from '@app/components/Common/Badge';
import Button from '@app/components/Common/Button';
import CachedImage from '@app/components/Common/CachedImage';
import LoadingSpinner from '@app/components/Common/LoadingSpinner';
import PageTitle from '@app/components/Common/PageTitle';
import Tag from '@app/components/Common/Tag';
import SerialRequestModal from '@app/components/Serials/SerialRequestModal';
import { takenUnits } from '@app/components/Serials/requestUnits';
import { mangaCoverUrl } from '@app/components/Serials/serials';
import useSettings from '@app/hooks/useSettings';
import { useUser } from '@app/hooks/useUser';
import globalMessages from '@app/i18n/globalMessages';
import ErrorPage from '@app/pages/_error';
import defineMessages from '@app/utils/defineMessages';
import { ArrowDownTrayIcon } from '@heroicons/react/24/outline';
import { canRequestSerial } from '@server/books/lib/permissionsExt';
import { MediaStatus } from '@server/constants/media';
import type {
  ComicIssueList,
  ComicSeries,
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
  overviewunavailable: 'Overview unavailable.',
  status: 'Status',
  format: 'Format',
  year: 'First published',
  years: 'Published',
  volumes: 'Volumes',
  chapters: 'Chapters',
  rating: 'Rating',
  publishers: 'Publishers',
  publisher: 'Publisher',
  imprint: 'Imprint',
  issues: 'Issues',
  volume: 'Vol. {volume}',
  chapterRange: 'Ch. {from}–{to}',
  loose: 'Chapters {from}–{to} are not in a volume yet.',
  chaptersOnly: 'This series is tracked by chapter: it has no volumes.',
  volumesUnavailable: 'The volume list is not available right now.',
  issuesUnavailable: 'The issue list is not available right now.',
  jpDate: 'JP {date}',
  enDate: 'EN {date}',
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
  status?: ReactNode;
  actions?: ReactNode;
  year?: number | null;
  image?: string | null;
  attributes: string[];
  tagline?: string | null;
  description?: string | null;
  tags: string[];
  facts: ReactNode;
  children: ReactNode;
}

const DetailLayout = ({
  title,
  status,
  actions,
  year,
  image,
  attributes,
  tagline,
  description,
  tags,
  facts,
  children,
}: LayoutProps) => {
  const intl = useIntl();
  const text = plainText(description);
  return (
    <div className="media-page" data-testid="serial-details">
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
          <div className="media-facts">{facts}</div>
        </div>
      </div>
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
  onClick,
}: {
  type: 'manga' | 'comic';
  mediaInfo?: SerialMediaInfo;
  onClick: () => void;
}) => {
  const intl = useIntl();
  const { user } = useUser();
  if (!user || !canRequestSerial(user, type)) {
    return null;
  }
  const taken = takenUnits(mediaInfo?.requests);
  if (taken.all) {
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

const capitalize = (value?: string | null) =>
  value ? value.charAt(0).toUpperCase() + value.slice(1) : '';

const useSeriesId = () => {
  const router = useRouter();
  const raw = Number(router.query.seriesId);
  return Number.isInteger(raw) && raw > 0 ? raw : null;
};

/** `/manga/[seriesId]` (fork): series facts and the volume map, read-only. */
export const MangaDetails = () => {
  const intl = useIntl();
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

  if (!enabled || !id) {
    return <ErrorPage statusCode={404} />;
  }
  if (error) {
    return <ErrorPage statusCode={errorStatus(error)} />;
  }
  if (!data) {
    return <LoadingSpinner />;
  }

  const english = data.publishers?.filter((p) => p.language === 'en') ?? [];

  return (
    <DetailLayout
      status={<SerialStatus mediaInfo={data.mediaInfo} />}
      actions={
        <>
          <RequestButton
            type="manga"
            mediaInfo={data.mediaInfo}
            onClick={() => setRequesting(true)}
          />
          <SerialRequestModal
            show={requesting}
            type="manga"
            seriesId={data.id}
            title={data.title}
            volumes={
              map?.mode === 'volumes'
                ? map.volumes.map((volume) => String(volume.volume))
                : null
            }
            loose={map?.loose}
            requests={data.mediaInfo?.requests}
            onComplete={() => {
              setRequesting(false);
              mutate();
            }}
            onCancel={() => setRequesting(false)}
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
      facts={
        <>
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
              {data.finalVolume}
            </Fact>
          )}
          {data.totalChapters != null && (
            <Fact label={intl.formatMessage(messages.chapters)}>
              {data.totalChapters}
            </Fact>
          )}
          {data.rating != null && (
            <Fact label={intl.formatMessage(messages.rating)}>
              {Math.round(data.rating)}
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
      ) : map.mode === 'chapters' ? (
        <p className="text-gray-400">
          {intl.formatMessage(messages.chaptersOnly)}
        </p>
      ) : (
        <>
          <ul
            className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4"
            data-testid="manga-volumes"
          >
            {map.volumes.map((volume) => (
              <li
                key={volume.volume}
                className="rounded-md bg-gray-800 px-3 py-2 text-sm ring-1 ring-gray-700"
              >
                <div className="font-semibold text-white">
                  {intl.formatMessage(messages.volume, {
                    volume: volume.volume,
                  })}
                </div>
                {volume.chapters && (
                  <div className="text-gray-300">
                    {intl.formatMessage(messages.chapterRange, {
                      from: volume.chapters[0],
                      to: volume.chapters[1],
                    })}
                  </div>
                )}
                {volume.enDate && (
                  <div className="text-xs text-gray-400">
                    {intl.formatMessage(messages.enDate, {
                      date: volume.enDate,
                    })}
                  </div>
                )}
                {!volume.enDate && volume.jpDate && (
                  <div className="text-xs text-gray-400">
                    {intl.formatMessage(messages.jpDate, {
                      date: volume.jpDate,
                    })}
                  </div>
                )}
              </li>
            ))}
          </ul>
          {map.loose && (
            <p className="mt-2 text-sm text-gray-400">
              {intl.formatMessage(messages.loose, {
                from: map.loose.from,
                to: map.loose.to,
              })}
            </p>
          )}
        </>
      )}
    </DetailLayout>
  );
};

/**
 * `/comics/[seriesId]` (fork): series facts and its issues, read-only. Trade reprint lists are
 * never loaded here (a cold one takes ~25 s at scriptorium); there are no requests yet.
 */
export const ComicDetails = () => {
  const intl = useIntl();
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

  if (!enabled || !id) {
    return <ErrorPage statusCode={404} />;
  }
  if (error) {
    return <ErrorPage statusCode={errorStatus(error)} />;
  }
  if (!data) {
    return <LoadingSpinner />;
  }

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
            onClick={() => setRequesting(true)}
          />
          <SerialRequestModal
            show={requesting}
            type="comic"
            seriesId={data.cvId}
            title={data.displayName}
            requests={data.mediaInfo?.requests}
            onComplete={() => {
              setRequesting(false);
              mutate();
            }}
            onCancel={() => setRequesting(false)}
          />
        </>
      }
      title={data.displayName}
      image={data.image}
      attributes={[data.publisher ?? '', data.imprint ?? '']}
      description={data.description}
      tags={data.genres ?? []}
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
              {data.issueCount}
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
                <span className="font-semibold text-white">
                  {intl.formatMessage(messages.issue, {
                    number: issue.number,
                  })}
                </span>
                {issue.title && (
                  <span className="ml-2 text-gray-300">{issue.title}</span>
                )}
              </span>
              <span className="ml-2 shrink-0 text-xs text-gray-400">
                {issue.storeDate ?? issue.coverDate ?? ''}
              </span>
            </li>
          ))}
        </ul>
      )}
    </DetailLayout>
  );
};
