import Button from '@app/components/Common/Button';
import Modal from '@app/components/Common/Modal';
import {
  issueOptions,
  issueTypeLabel,
} from '@app/components/IssueModal/constants';
import { isIssueTypeOffered } from '@app/components/IssueModal/issueTypes';
import { serialImageUrl } from '@app/components/Serials/serialImage';
import useSettings from '@app/hooks/useSettings';
import useToasts from '@app/hooks/useToasts';
import { Permission, useUser } from '@app/hooks/useUser';
import globalMessages from '@app/i18n/globalMessages';
import defineMessages from '@app/utils/defineMessages';
import { Label, Radio, RadioGroup } from '@headlessui/react';
import { ArrowRightCircleIcon } from '@heroicons/react/24/solid';
import type { BookDetails } from '@server/books/interfaces/book';
import { MediaStatus } from '@server/constants/media';
import type Issue from '@server/entity/Issue';
import type { MovieDetails } from '@server/models/Movie';
import type { TvDetails } from '@server/models/Tv';
import type { ComicSeries, MangaSeries } from '@server/serials/api/scriptorium';
import type { SerialMediaInfo } from '@server/serials/lib/mediaInfo';
import axios from 'axios';
import { Field, Formik } from 'formik';
import Link from 'next/link';
import { useIntl } from 'react-intl';
import useSWR, { mutate } from 'swr';
import * as Yup from 'yup';

const messages = defineMessages('components.IssueModal.CreateIssueModal', {
  validationMessageRequired: 'You must provide a description',
  whatswrong: "What's wrong?",
  providedetail:
    'Please provide a detailed explanation of the issue you encountered.',
  extras: 'Extras',
  season: 'Season {seasonNumber}',
  episode: 'Episode {episodeNumber}',
  allseasons: 'All Seasons',
  allepisodes: 'All Episodes',
  problemseason: 'Affected Season',
  problemepisode: 'Affected Episode',
  toastSuccessCreate:
    'Issue report for <strong>{title}</strong> submitted successfully!',
  toastFailedCreate: 'Something went wrong while submitting the issue.',
  toastviewissue: 'View Issue',
  reportissue: 'Report an Issue',
  problemvolume: 'Affected Volume',
  problemissue: 'Affected Issue',
  allvolumes: 'All Volumes',
  allissues: 'All Issues',
  volume: 'Volume {number}',
  issue: 'Issue #{number}',
  submitissue: 'Submit Issue',
});

type SerialData = (MangaSeries | ComicSeries) & { mediaInfo?: SerialMediaInfo };
type IssueData = MovieDetails | TvDetails | BookDetails | SerialData;

// Books and manga have a title like movies, so they take the same branch as a movie.
const isMovie = (
  movie: IssueData
): movie is MovieDetails | BookDetails | MangaSeries => {
  return (movie as MovieDetails).title !== undefined;
};

const isTv = (data: IssueData): data is TvDetails =>
  (data as TvDetails).seasons !== undefined;

const dataTitle = (data: IssueData) =>
  isMovie(data) ? data.title : (data as TvDetails | ComicSeries).name;

const classNames = (...classes: string[]) => {
  return classes.filter(Boolean).join(' ');
};

interface CreateIssueModalProps {
  mediaType: 'movie' | 'tv' | 'book' | 'manga' | 'comic';
  tmdbId?: number;
  hardcoverId?: number;
  /** Manga (MangaBaka id) and comics (ComicVine id). */
  seriesId?: number;
  onCancel?: () => void;
}

const CreateIssueModal = ({
  onCancel,
  mediaType,
  tmdbId,
  hardcoverId,
  seriesId,
}: CreateIssueModalProps) => {
  const intl = useIntl();
  const settings = useSettings();
  const { hasPermission } = useUser();
  const { addToast } = useToasts();
  const isSerial = mediaType === 'manga' || mediaType === 'comic';
  const mediaId =
    mediaType === 'book' ? hardcoverId : isSerial ? seriesId : tmdbId;
  const api = mediaType === 'comic' ? 'comics' : mediaType;
  const { data, error } = useSWR<IssueData>(
    mediaId ? `/api/v1/${api}/${mediaId}` : null
  );
  const availableIssueOptions = issueOptions.filter((option) =>
    isIssueTypeOffered(option.issueType, mediaType)
  );

  if (!mediaId) {
    return null;
  }

  // Manga and comics: the volumes/issues Kavita holds, as whole numbers (the issue's problemSeason column is an int).
  const availableUnits = isSerial
    ? [
        ...new Set(
          ((data as SerialData | undefined)?.mediaInfo?.units ?? [])
            .filter(
              (unit) =>
                unit.kind === (mediaType === 'comic' ? 'issue' : 'volume') &&
                (unit.status === MediaStatus.AVAILABLE ||
                  unit.status === MediaStatus.PARTIALLY_AVAILABLE) &&
                /^[1-9]\d*$/.test(unit.number)
            )
            .map((unit) => Number(unit.number))
        ),
      ].sort((a, b) => a - b)
    : [];

  const availableSeasons = (
    (data && isTv(data) ? data.mediaInfo?.seasons : undefined) ?? []
  )
    .filter(
      (season) =>
        season.status === MediaStatus.AVAILABLE ||
        season.status === MediaStatus.PARTIALLY_AVAILABLE ||
        (settings.currentSettings.series4kEnabled &&
          hasPermission([Permission.REQUEST_4K, Permission.REQUEST_4K_TV], {
            type: 'or',
          }) &&
          (season.status4k === MediaStatus.AVAILABLE ||
            season.status4k === MediaStatus.PARTIALLY_AVAILABLE))
    )
    .map((season) => season.seasonNumber);

  const CreateIssueModalSchema = Yup.object().shape({
    message: Yup.string().required(
      intl.formatMessage(messages.validationMessageRequired)
    ),
  });

  return (
    <Formik
      initialValues={{
        selectedIssue: availableIssueOptions[0],
        message: '',
        problemSeason: availableSeasons.length === 1 ? availableSeasons[0] : 0,
        problemEpisode: 0,
      }}
      validationSchema={CreateIssueModalSchema}
      onSubmit={async (values) => {
        try {
          const newIssue = await axios.post<Issue>('/api/v1/issue', {
            issueType: values.selectedIssue.issueType,
            message: values.message,
            mediaId: data?.mediaInfo?.id,
            problemSeason: Number(values.problemSeason),
            problemEpisode:
              !isSerial && values.problemSeason > 0 ? values.problemEpisode : 0,
          });

          if (data) {
            addToast(
              <>
                <div>
                  {intl.formatMessage(messages.toastSuccessCreate, {
                    title: dataTitle(data),
                    strong: (msg: React.ReactNode) => <strong>{msg}</strong>,
                  })}
                </div>
                <Link href={`/issues/${newIssue.data.id}`} legacyBehavior>
                  <Button as="a" className="mt-4">
                    <span>{intl.formatMessage(messages.toastviewissue)}</span>
                    <ArrowRightCircleIcon />
                  </Button>
                </Link>
              </>,
              {
                appearance: 'success',
                autoDismiss: true,
              }
            );

            mutate('/api/v1/issue/count');
          }

          if (onCancel) {
            onCancel();
          }
        } catch {
          addToast(intl.formatMessage(messages.toastFailedCreate), {
            appearance: 'error',
            autoDismiss: true,
          });
        }
      }}
    >
      {({ handleSubmit, values, setFieldValue, errors, touched }) => {
        return (
          <Modal
            backgroundClickable
            onCancel={onCancel}
            title={intl.formatMessage(messages.reportissue)}
            subTitle={data ? dataTitle(data) : undefined}
            cancelText={intl.formatMessage(globalMessages.close)}
            onOk={() => handleSubmit()}
            okText={intl.formatMessage(messages.submitissue)}
            loading={!data && !error}
            backdrop={
              data && 'backdropPath' in data
                ? `https://image.tmdb.org/t/p/w1920_and_h800_multi_faces/${data.backdropPath}`
                : data && 'bannerImage' in data && data.bannerImage
                  ? serialImageUrl(
                      data.bannerImage,
                      settings.currentSettings.cacheImages
                    )
                  : undefined
            }
          >
            {isSerial && (
              <div className="form-row">
                <label htmlFor="problemSeason" className="text-label">
                  {intl.formatMessage(
                    mediaType === 'comic'
                      ? messages.problemissue
                      : messages.problemvolume
                  )}
                </label>
                <div className="form-input-area">
                  <div className="form-input-field">
                    <Field as="select" id="problemSeason" name="problemSeason">
                      <option value={0}>
                        {intl.formatMessage(
                          mediaType === 'comic'
                            ? messages.allissues
                            : messages.allvolumes
                        )}
                      </option>
                      {availableUnits.map((unit) => (
                        <option value={unit} key={`problem-unit-${unit}`}>
                          {intl.formatMessage(
                            mediaType === 'comic'
                              ? messages.issue
                              : messages.volume,
                            { number: unit }
                          )}
                        </option>
                      ))}
                    </Field>
                  </div>
                </div>
              </div>
            )}
            {mediaType === 'tv' && data && isTv(data) && (
              <>
                <div className="form-row">
                  <label htmlFor="problemSeason" className="text-label">
                    {intl.formatMessage(messages.problemseason)}
                    <span className="label-required">*</span>
                  </label>
                  <div className="form-input-area">
                    <div className="form-input-field">
                      <Field
                        as="select"
                        id="problemSeason"
                        name="problemSeason"
                        disabled={availableSeasons.length === 1}
                      >
                        {availableSeasons.length > 1 && (
                          <option value={0}>
                            {intl.formatMessage(messages.allseasons)}
                          </option>
                        )}
                        {availableSeasons.map((season) => (
                          <option
                            value={season}
                            key={`problem-season-${season}`}
                          >
                            {season === 0
                              ? intl.formatMessage(messages.extras)
                              : intl.formatMessage(messages.season, {
                                  seasonNumber: season,
                                })}
                          </option>
                        ))}
                      </Field>
                    </div>
                  </div>
                </div>
                {values.problemSeason > 0 && (
                  <div className="form-row mb-2">
                    <label htmlFor="problemEpisode" className="text-label">
                      {intl.formatMessage(messages.problemepisode)}
                      <span className="label-required">*</span>
                    </label>
                    <div className="form-input-area">
                      <div className="form-input-field">
                        <Field
                          as="select"
                          id="problemEpisode"
                          name="problemEpisode"
                        >
                          <option value={0}>
                            {intl.formatMessage(messages.allepisodes)}
                          </option>
                          {[
                            ...Array(
                              data.seasons.find(
                                (season) =>
                                  Number(values.problemSeason) ===
                                  season.seasonNumber
                              )?.episodeCount ?? 0
                            ),
                          ].map((i, index) => (
                            <option
                              value={index + 1}
                              key={`problem-episode-${index + 1}`}
                            >
                              {intl.formatMessage(messages.episode, {
                                episodeNumber: index + 1,
                              })}
                            </option>
                          ))}
                        </Field>
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}
            <RadioGroup
              value={values.selectedIssue}
              onChange={(issue) => setFieldValue('selectedIssue', issue)}
              className="mt-4"
            >
              <Label className="sr-only">Select an Issue</Label>
              <div className="-space-y-px overflow-hidden rounded-md bg-gray-800/30">
                {availableIssueOptions.map((setting, index) => (
                  <Radio
                    key={`issue-type-${setting.issueType}`}
                    as="div"
                    value={setting}
                    className={({ checked }) =>
                      classNames(
                        index === 0 ? 'rounded-tl-md rounded-tr-md' : '',
                        index === availableIssueOptions.length - 1
                          ? 'rounded-bl-md rounded-br-md'
                          : '',
                        checked
                          ? 'z-10 border border-indigo-500 bg-indigo-400/20'
                          : 'border-gray-500',
                        'relative flex cursor-pointer border p-4 focus:outline-none'
                      )
                    }
                  >
                    {({ focus, checked }) => (
                      <>
                        <span
                          className={`${
                            checked
                              ? 'border-transparent bg-indigo-600'
                              : 'border-gray-300 bg-white'
                          } ${
                            focus ? 'ring-2 ring-indigo-300 ring-offset-2' : ''
                          } mt-0.5 flex h-4 w-4 cursor-pointer items-center justify-center rounded-full border`}
                          aria-hidden="true"
                        >
                          <span className="h-1.5 w-1.5 rounded-full bg-white" />
                        </span>
                        <div className="ml-3 flex flex-col">
                          <Label
                            as="span"
                            className={`block text-sm font-medium ${
                              checked ? 'text-indigo-100' : 'text-gray-100'
                            }`}
                          >
                            {intl.formatMessage(
                              issueTypeLabel(setting.issueType, mediaType) ??
                                setting.name
                            )}
                          </Label>
                        </div>
                      </>
                    )}
                  </Radio>
                ))}
              </div>
            </RadioGroup>
            <div className="mt-4 flex-col space-y-2">
              <label htmlFor="message">
                {intl.formatMessage(messages.whatswrong)}
                <span className="label-required">*</span>
              </label>
              <Field
                as="textarea"
                name="message"
                id="message"
                className="h-28"
                placeholder={intl.formatMessage(messages.providedetail)}
              />
              {errors.message &&
                touched.message &&
                typeof errors.message === 'string' && (
                  <div className="error">{errors.message}</div>
                )}
            </div>
          </Modal>
        );
      }}
    </Formik>
  );
};

export default CreateIssueModal;
