import AudibleLogo from '@app/assets/services/audible.svg';
import HardcoverLogo from '@app/assets/services/hardcover.svg';
import BookCard from '@app/components/Books/BookCard';
import BookRequestModal from '@app/components/Books/BookRequestModal';
import {
  getAudioOptions,
  hasSelectableEdition,
  type BookAudioOption,
} from '@app/components/Books/BookRequestModal/requestSelection';
import {
  formatRating,
  formatSeriesPosition,
  getFormatStatus,
  getRuntimeParts,
  getTopRatedChoice,
  hasRequestableFormat,
} from '@app/components/Books/bookInfo';
import useAudioChoices from '@app/components/Books/useAudioChoices';
import Button from '@app/components/Common/Button';
import CachedImage from '@app/components/Common/CachedImage';
import LoadingSpinner from '@app/components/Common/LoadingSpinner';
import PageTitle from '@app/components/Common/PageTitle';
import Tag from '@app/components/Common/Tag';
import Tooltip from '@app/components/Common/Tooltip';
import IssueModal from '@app/components/IssueModal';
import ManageSlideOver from '@app/components/ManageSlideOver';
import Slider from '@app/components/Slider';
import StatusBadge from '@app/components/StatusBadge';
import useSettings from '@app/hooks/useSettings';
import { Permission, useUser } from '@app/hooks/useUser';
import ErrorPage from '@app/pages/_error';
import defineMessages from '@app/utils/defineMessages';
import {
  ArrowDownTrayIcon,
  CogIcon,
  ExclamationTriangleIcon,
} from '@heroicons/react/24/outline';
import type {
  BookAuthorBooksResponse,
  BookDetails as BookDetailsType,
} from '@server/books/interfaces/book';
import { canRequestFormat } from '@server/books/lib/permissionsExt';
import { IssueStatus } from '@server/constants/issue';
import { MediaStatus } from '@server/constants/media';
import axios from 'axios';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { Fragment, useEffect, useState } from 'react';
import { useIntl } from 'react-intl';
import useSWR from 'swr';
import EditionList from './EditionList';

const messages = defineMessages('components.Books.BookDetails', {
  overview: 'Overview',
  overviewunavailable: 'Overview unavailable.',
  request: 'Request',
  reportissue: 'Report an Issue',
  managebook: 'Manage Book',
  nothingToRequest:
    'Every audiobook and ebook edition is already requested or available.',
  noRequestableEditions: 'No audiobook or ebook editions are available.',
  seriesPosition: '{series} #{position}',
  hardcoverUserScore:
    'Hardcover User Score ({count, plural, one {# rating} other {# ratings}})',
  audibleUserScore:
    'Audible User Score ({count, plural, one {# rating} other {# ratings}})',
  pages: '{count, number} pages',
  runtime: '{hours}h {minutes}m',
  runtimeMinutes: '{minutes}m',
  audiobook: 'Audiobook',
  ebook: 'Ebook',
  notRequested: 'Not requested',
  releaseYear: 'Release Year',
  similar: 'Similar Books',
});

const BookDetails = () => {
  const intl = useIntl();
  const router = useRouter();
  const settings = useSettings();
  const { user, hasPermission } = useUser();
  const booksEnabled = settings.currentSettings.booksEnabled;
  const [requestModal, setRequestModal] = useState(false);
  const [showIssueModal, setShowIssueModal] = useState(false);
  const [showManager, setShowManager] = useState(false);
  const bookId = router.query.bookId;

  const {
    data,
    error,
    mutate: revalidate,
  } = useSWR<BookDetailsType>(
    booksEnabled && bookId ? `/api/v1/book/${bookId}` : null
  );
  // Loaded after the page, for the edition list and the request button.
  const { audioChoices, isLoading: audiobooksLoading } = useAudioChoices(
    booksEnabled && typeof bookId === 'string' ? bookId : undefined
  );
  const { data: similar, error: similarError } =
    useSWR<BookAuthorBooksResponse>(
      booksEnabled && bookId ? `/api/v1/book/${bookId}/similar` : null
    );

  useEffect(() => {
    if (router.query.manage === '1') {
      setShowManager(true);
      router.replace(
        {
          pathname: router.pathname,
          query: { bookId: router.query.bookId },
        },
        undefined,
        { shallow: true }
      );
    }
  }, [router, router.query.manage]);

  if (!booksEnabled) {
    return <ErrorPage statusCode={404} />;
  }

  if (!data && !error) {
    return <LoadingSpinner />;
  }

  if (!data) {
    return (
      <ErrorPage
        statusCode={axios.isAxiosError(error) ? error.response?.status : 500}
      />
    );
  }

  const authors = data.authors.map((author) => (
    <Link
      key={`author-${author.id}`}
      href={`/book/author/${author.id}`}
      className="hover:underline"
    >
      {author.name}
    </Link>
  ));
  const rating = formatRating(data.rating);
  const audibleChoice = getTopRatedChoice(audioChoices);
  const runtime = getRuntimeParts(data.audioSeconds);
  const canRequest =
    !!user &&
    (canRequestFormat(user, 'audiobook') || canRequestFormat(user, 'ebook'));
  const hasFreeEdition =
    !!user && hasSelectableEdition({ ...data, audioChoices }, user);
  const audioOptions = getAudioOptions({ ...data, audioChoices });
  const genres = data.tags.filter((tag) => tag.type.toLowerCase() === 'genre');
  const otherTags = data.tags.filter(
    (tag) => tag.type.toLowerCase() !== 'genre'
  );

  const formatAvailability = (
    format: 'audiobook' | 'ebook',
    editions: BookAudioOption[]
  ) =>
    editions.length > 0 && (
      <div className="media-fact" key={format}>
        <span>{intl.formatMessage(messages[format])}</span>
        <span className="media-fact-value">
          {getFormatStatus(editions) !== undefined ? (
            <StatusBadge status={getFormatStatus(editions)} mediaType="book" />
          ) : (
            intl.formatMessage(messages.notRequested)
          )}
        </span>
      </div>
    );

  return (
    <div
      className="media-page"
      style={{
        height: 493,
      }}
      data-testid="book-details"
    >
      <PageTitle title={data.title} />
      <IssueModal
        onCancel={() => setShowIssueModal(false)}
        show={showIssueModal}
        mediaType="book"
        hardcoverId={data.id}
      />
      <ManageSlideOver
        data={data}
        mediaType="book"
        onClose={() => {
          setShowManager(false);
          router.replace(
            {
              pathname: router.pathname,
              query: { bookId: router.query.bookId },
            },
            undefined,
            { shallow: true }
          );
        }}
        revalidate={() => revalidate()}
        show={showManager}
      />
      <BookRequestModal
        hardcoverId={data.id}
        show={requestModal}
        onComplete={() => {
          revalidate();
          setRequestModal(false);
        }}
        onCancel={() => setRequestModal(false)}
      />
      <div className="media-header">
        <div className="media-poster">
          <CachedImage
            type="hardcover"
            src={data.coverUrl || '/images/seerr_poster_not_found.png'}
            alt=""
            sizes="100vw"
            style={{ width: '100%', height: 'auto' }}
            width={600}
            height={900}
            priority
          />
        </div>
        <div className="media-title">
          <div className="media-status">
            <StatusBadge status={data.mediaInfo?.status} mediaType="book" />
          </div>
          <h1 data-testid="media-title">
            {data.title}{' '}
            {data.releaseYear != null && (
              <span className="media-year">({data.releaseYear})</span>
            )}
          </h1>
          <span className="media-attributes">
            {authors.map((author, index) => (
              <Fragment key={`author-attr-${index}`}>
                {index > 0 && <span>,</span>}
                {author}
              </Fragment>
            ))}
            {data.series.map((series) => (
              <Fragment key={`series-attr-${series.id}`}>
                <span>|</span>
                <Link
                  href={`/book/series/${series.id}`}
                  data-testid="book-series-link"
                >
                  {series.position !== undefined && series.position !== null
                    ? intl.formatMessage(messages.seriesPosition, {
                        series: series.name,
                        position: formatSeriesPosition(series.position),
                      })
                    : series.name}
                </Link>
              </Fragment>
            ))}
          </span>
        </div>
        <div className="media-actions">
          {canRequest && (
            <Tooltip
              content={
                hasFreeEdition
                  ? undefined
                  : intl.formatMessage(
                      hasRequestableFormat(data)
                        ? messages.nothingToRequest
                        : messages.noRequestableEditions
                    )
              }
            >
              <span>
                <Button
                  buttonType="primary"
                  disabled={!hasFreeEdition}
                  onClick={() => setRequestModal(true)}
                  data-testid="book-request-button"
                >
                  <ArrowDownTrayIcon />
                  <span>{intl.formatMessage(messages.request)}</span>
                </Button>
              </span>
            </Tooltip>
          )}
          {(data.mediaInfo?.status === MediaStatus.AVAILABLE ||
            data.mediaInfo?.status === MediaStatus.PARTIALLY_AVAILABLE) &&
            hasPermission(
              [Permission.CREATE_ISSUES, Permission.MANAGE_ISSUES],
              { type: 'or' }
            ) && (
              <Tooltip content={intl.formatMessage(messages.reportissue)}>
                <Button
                  buttonType="warning"
                  onClick={() => setShowIssueModal(true)}
                  className="ml-2 first:ml-0"
                  data-testid="book-report-issue"
                >
                  <ExclamationTriangleIcon />
                </Button>
              </Tooltip>
            )}
          {hasPermission(Permission.MANAGE_REQUESTS) &&
            data.mediaInfo &&
            (data.mediaInfo.jellyfinMediaId ||
              data.mediaInfo.status !== MediaStatus.UNKNOWN) && (
              <Tooltip content={intl.formatMessage(messages.managebook)}>
                <Button
                  buttonType="ghost"
                  onClick={() => setShowManager(true)}
                  className="relative ml-2 first:ml-0"
                  data-testid="book-manage-button"
                >
                  <CogIcon className="!mr-0" />
                  {hasPermission(
                    [Permission.MANAGE_ISSUES, Permission.VIEW_ISSUES],
                    { type: 'or' }
                  ) &&
                    (
                      data.mediaInfo?.issues?.filter(
                        (issue) => issue.status === IssueStatus.OPEN
                      ) ?? []
                    ).length > 0 && (
                      <>
                        <div className="absolute -right-1 -top-1 h-3 w-3 rounded-full bg-red-600" />
                        <div className="absolute -right-1 -top-1 h-3 w-3 animate-ping rounded-full bg-red-600" />
                      </>
                    )}
                </Button>
              </Tooltip>
            )}
        </div>
      </div>
      <div className="media-overview">
        <div className="media-overview-left">
          {data.subtitle && <div className="tagline">{data.subtitle}</div>}
          <h2>{intl.formatMessage(messages.overview)}</h2>
          <p>
            {data.description
              ? data.description
              : intl.formatMessage(messages.overviewunavailable)}
          </p>
          {(genres.length > 0 || otherTags.length > 0) && (
            <div className="mt-6" data-testid="book-tags">
              {[...genres, ...otherTags].map((tag) => (
                <span
                  key={`tag-${tag.type}-${tag.slug}`}
                  className="mb-2 mr-2 inline-flex last:mr-0"
                >
                  <Tag>{tag.name}</Tag>
                </span>
              ))}
            </div>
          )}
          <div className="mt-6">
            <EditionList
              key={data.id}
              book={{ ...data, audioChoices }}
              audiobooksLoading={audiobooksLoading}
            />
          </div>
        </div>
        <div className="media-overview-right">
          <div className="media-facts">
            {(rating || audibleChoice) && (
              <div className="media-ratings" data-testid="book-ratings">
                {rating && (
                  <Tooltip
                    content={intl.formatMessage(messages.hardcoverUserScore, {
                      count: data.ratingsCount,
                    })}
                  >
                    <div className="media-rating">
                      <HardcoverLogo className="w-6" />
                      <span>{rating}</span>
                    </div>
                  </Tooltip>
                )}
                {audibleChoice && (
                  <Tooltip
                    content={intl.formatMessage(messages.audibleUserScore, {
                      count: audibleChoice.ratingsCount ?? 0,
                    })}
                  >
                    <a
                      href={`https://www.audible.com/pd/${audibleChoice.asin}`}
                      className="media-rating"
                      target="_blank"
                      rel="noreferrer"
                    >
                      <AudibleLogo className="w-6" />
                      <span>{formatRating(audibleChoice.rating)}</span>
                    </a>
                  </Tooltip>
                )}
              </div>
            )}
            {(audioOptions.length > 0 || data.editions.ebook.length > 0) && (
              <>
                {formatAvailability('audiobook', audioOptions)}
                {formatAvailability('ebook', data.editions.ebook)}
              </>
            )}
            {runtime && (
              <div className="media-fact">
                <span>{intl.formatMessage(messages.audiobook)}</span>
                <span className="media-fact-value">
                  {runtime.hours > 0
                    ? intl.formatMessage(messages.runtime, runtime)
                    : intl.formatMessage(messages.runtimeMinutes, {
                        minutes: runtime.minutes,
                      })}
                </span>
              </div>
            )}
            {data.pages ? (
              <div className="media-fact">
                <span>{intl.formatMessage(messages.ebook)}</span>
                <span className="media-fact-value">
                  {intl.formatMessage(messages.pages, { count: data.pages })}
                </span>
              </div>
            ) : null}
            {data.releaseYear != null && (
              <div className="media-fact">
                <span>{intl.formatMessage(messages.releaseYear)}</span>
                <span className="media-fact-value">{data.releaseYear}</span>
              </div>
            )}
          </div>
        </div>
      </div>
      {similar && similar.results.length > 0 && !similarError && (
        <>
          <div className="slider-header">
            <div className="slider-title">
              <span>{intl.formatMessage(messages.similar)}</span>
            </div>
          </div>
          <Slider
            sliderKey="book-similar"
            isLoading={false}
            isEmpty={false}
            placeholder={<BookCard.Placeholder />}
            items={similar.results.slice(0, 20).map((book) => (
              <BookCard key={book.id} book={book} />
            ))}
          />
        </>
      )}
      <div className="extra-bottom-space relative" />
    </div>
  );
};

export default BookDetails;
