import Button from '@app/components/Common/Button';
import MultiRangeSlider from '@app/components/Common/MultiRangeSlider';
import SlideOver from '@app/components/Common/SlideOver';
import {
  ChipSelect,
  SerialPublisherSelector,
  SerialTagSelector,
  type SerialOption,
} from '@app/components/Serials/SerialSelectors';
import {
  CONTENT_RATINGS,
  SERIAL_FILTER_BOUNDS,
  activeContentRatings,
  clearedSerialFilters,
  contentRatingValue,
  countSerialFilters,
  joinKeys,
  rangeValue,
  splitKeys,
} from '@app/components/Serials/serials';
import { useBatchUpdateQueryParams } from '@app/hooks/useUpdateQueryParams';
import defineMessages from '@app/utils/defineMessages';
import { XCircleIcon } from '@heroicons/react/24/outline';
import type { MangaGenre } from '@server/serials/api/scriptorium';
import { useMemo } from 'react';
import { useIntl } from 'react-intl';
import type { MultiValue } from 'react-select';
import Select from 'react-select';
import useSWR from 'swr';

const messages = defineMessages('components.Serials.MangaFilterSlideover', {
  filters: 'Filters',
  activefilters:
    '{count, plural, one {# Active Filter} other {# Active Filters}}',
  clearfilters: 'Clear Active Filters',
  format: 'Format',
  anyFormat: 'Any format',
  genres: 'Genres',
  anyGenre: 'Any genre',
  tags: 'Tags',
  excludeTags: 'Exclude Genres & Tags',
  demographic: 'Demographic',
  anyDemographic: 'Any demographic',
  status: 'Status',
  anyStatus: 'Any status',
  firstPublished: 'First Published',
  yearText: 'First published {minValue}–{maxValue}',
  rating: 'Minimum Rating',
  anyRating: 'Any rating',
  ratingOption: '{rating}+',
  ratingsCount: 'Minimum Number of Ratings',
  anyCount: 'Any number',
  countOption: '{count}+ ratings',
  volumes: 'Length (Volumes)',
  volumesText: '{minValue}–{maxValue} volumes',
  language: 'Original Language',
  anyLanguage: 'Any language',
  publisher: 'Publisher',
  licensedEn: 'Licensed in English',
  printOnly: 'Print only (leave out digital-only platforms)',
  animeExists: 'Has an anime',
  contentRating: 'Content Rating',
  manga: 'Manga',
  manhwa: 'Manhwa',
  manhua: 'Manhua',
  novel: 'Light Novel',
  oel: 'OEL',
  other: 'Other',
  shounen: 'Shounen',
  shoujo: 'Shoujo',
  seinen: 'Seinen',
  josei: 'Josei',
  kodomo: 'Kodomo',
  releasing: 'Releasing',
  completed: 'Completed',
  hiatus: 'Hiatus',
  cancelled: 'Cancelled',
  upcoming: 'Upcoming',
  unknown: 'Unknown',
  ja: 'Japanese',
  ko: 'Korean',
  zh: 'Chinese',
  en: 'English',
  safe: 'Safe',
  suggestive: 'Suggestive',
  erotica: 'Erotica',
  pornographic: 'Pornographic',
});

type MessageKey = keyof typeof messages;

const FORMATS = ['manga', 'manhwa', 'manhua', 'novel', 'oel', 'other'] as const;
const DEMOGRAPHICS = [
  'shounen',
  'shoujo',
  'seinen',
  'josei',
  'kodomo',
] as const;
const STATUSES = [
  'releasing',
  'completed',
  'hiatus',
  'cancelled',
  'upcoming',
  'unknown',
] as const;
const LANGUAGES = ['ja', 'ko', 'zh', 'en'] as const;
const RATING_OPTIONS = ['50', '60', '70', '80', '90'];
const RATINGS_COUNT_OPTIONS = ['10', '100', '1000'];

interface MangaFilterSlideoverProps {
  filters: Record<string, string>;
  show: boolean;
  onClose: () => void;
}

/** The Manga section's filters (fork), laid out like the Books and Movies filter panels. */
const MangaFilterSlideover = ({
  filters,
  show,
  onClose,
}: MangaFilterSlideoverProps) => {
  const intl = useIntl();
  const update = useBatchUpdateQueryParams({});
  const currentYear = new Date().getFullYear();
  const { mangaYearMin, volumesMin, volumesMax } = SERIAL_FILTER_BOUNDS;
  const ratings = activeContentRatings(filters);
  // Sexual-content genres and tags appear only when the chosen content ratings allow them.
  const ratingParams = filters.contentRating
    ? { contentRating: filters.contentRating }
    : undefined;
  const { data: genres } = useSWR<MangaGenre[]>(
    show
      ? `/api/v1/manga/genres${
          filters.contentRating
            ? `?contentRating=${encodeURIComponent(filters.contentRating)}`
            : ''
        }`
      : null
  );
  const genreOptions = useMemo<SerialOption[]>(
    () =>
      (genres ?? []).map((genre) => ({
        value: String(genre.id),
        label: genre.name,
      })),
    [genres]
  );
  const options = (values: readonly string[]): SerialOption[] =>
    values.map((value) => ({
      value,
      label: intl.formatMessage(messages[value as MessageKey]),
    }));

  const yearFrom = Number(filters.yearFrom ?? mangaYearMin);
  const yearTo = Number(filters.yearTo ?? currentYear);
  const count = countSerialFilters('manga', filters);

  return (
    <SlideOver
      show={show}
      title={intl.formatMessage(messages.filters)}
      subText={intl.formatMessage(messages.activefilters, { count })}
      onClose={() => onClose()}
    >
      <div className="flex flex-col space-y-4">
        <span className="text-lg font-semibold">
          {intl.formatMessage(messages.format)}
        </span>
        <ChipSelect
          inputId="manga-filter-format"
          options={options(FORMATS)}
          value={filters.format}
          placeholder={intl.formatMessage(messages.anyFormat)}
          onChange={(format) => update({ format })}
        />

        <span className="text-lg font-semibold">
          {intl.formatMessage(messages.genres)}
        </span>
        <Select<SerialOption, true>
          isMulti
          className="react-select-container"
          classNamePrefix="react-select"
          inputId="manga-filter-genres"
          options={genreOptions}
          value={genreOptions.filter((option) =>
            splitKeys(filters.genre).includes(option.value)
          )}
          placeholder={intl.formatMessage(messages.anyGenre)}
          onChange={(value: MultiValue<SerialOption>) =>
            update({ genre: joinKeys(value.map((option) => option.value)) })
          }
        />

        <span className="text-lg font-semibold">
          {intl.formatMessage(messages.tags)}
        </span>
        <SerialTagSelector
          inputId="manga-filter-tags"
          isMulti
          value={filters.tag}
          params={ratingParams}
          onChange={(tag) => update({ tag })}
        />

        <span className="text-lg font-semibold">
          {intl.formatMessage(messages.excludeTags)}
        </span>
        <SerialTagSelector
          inputId="manga-filter-exclude-tags"
          isMulti
          value={filters.excludeTag}
          params={ratingParams}
          onChange={(excludeTag) => update({ excludeTag })}
        />

        <span className="text-lg font-semibold">
          {intl.formatMessage(messages.demographic)}
        </span>
        <ChipSelect
          inputId="manga-filter-demographic"
          options={options(DEMOGRAPHICS)}
          value={filters.demographic}
          placeholder={intl.formatMessage(messages.anyDemographic)}
          onChange={(demographic) => update({ demographic })}
        />

        <span className="text-lg font-semibold">
          {intl.formatMessage(messages.status)}
        </span>
        <ChipSelect
          inputId="manga-filter-status"
          options={options(STATUSES)}
          value={filters.status}
          placeholder={intl.formatMessage(messages.anyStatus)}
          onChange={(status) => update({ status })}
        />

        <span className="text-lg font-semibold">
          {intl.formatMessage(messages.firstPublished)}
        </span>
        <div className="relative z-0">
          <MultiRangeSlider
            min={mangaYearMin}
            max={currentYear}
            defaultMinValue={yearFrom}
            defaultMaxValue={yearTo}
            onUpdateMin={(min) =>
              update({ yearFrom: rangeValue(min, mangaYearMin) })
            }
            onUpdateMax={(max) =>
              update({ yearTo: rangeValue(max, currentYear) })
            }
            subText={intl.formatMessage(messages.yearText, {
              minValue: yearFrom,
              maxValue: yearTo,
            })}
          />
        </div>

        <label htmlFor="manga-filter-rating" className="text-lg font-semibold">
          {intl.formatMessage(messages.rating)}
        </label>
        <select
          id="manga-filter-rating"
          value={filters.ratingMin ?? ''}
          onChange={(e) => update({ ratingMin: e.target.value || undefined })}
        >
          <option value="">{intl.formatMessage(messages.anyRating)}</option>
          {RATING_OPTIONS.map((rating) => (
            <option key={rating} value={rating}>
              {intl.formatMessage(messages.ratingOption, { rating })}
            </option>
          ))}
        </select>

        <label
          htmlFor="manga-filter-ratings-count"
          className="text-lg font-semibold"
        >
          {intl.formatMessage(messages.ratingsCount)}
        </label>
        <select
          id="manga-filter-ratings-count"
          value={filters.ratingCountMin ?? ''}
          onChange={(e) =>
            update({ ratingCountMin: e.target.value || undefined })
          }
        >
          <option value="">{intl.formatMessage(messages.anyCount)}</option>
          {RATINGS_COUNT_OPTIONS.map((value) => (
            <option key={value} value={value}>
              {intl.formatMessage(messages.countOption, {
                count: Number(value).toLocaleString(),
              })}
            </option>
          ))}
        </select>

        <span className="text-lg font-semibold">
          {intl.formatMessage(messages.volumes)}
        </span>
        <div className="relative z-0">
          <MultiRangeSlider
            min={volumesMin}
            max={volumesMax}
            defaultMinValue={Number(filters.volumesMin ?? volumesMin)}
            defaultMaxValue={Number(filters.volumesMax ?? volumesMax)}
            onUpdateMin={(min) =>
              update({ volumesMin: rangeValue(min, volumesMin) })
            }
            onUpdateMax={(max) =>
              update({ volumesMax: rangeValue(max, volumesMax) })
            }
            subText={intl.formatMessage(messages.volumesText, {
              minValue: filters.volumesMin ?? volumesMin,
              maxValue: filters.volumesMax ?? `${volumesMax}+`,
            })}
          />
        </div>

        <span className="text-lg font-semibold">
          {intl.formatMessage(messages.language)}
        </span>
        <ChipSelect
          inputId="manga-filter-language"
          options={options(LANGUAGES)}
          value={filters.language}
          placeholder={intl.formatMessage(messages.anyLanguage)}
          onChange={(language) => update({ language })}
        />

        <span className="text-lg font-semibold">
          {intl.formatMessage(messages.publisher)}
        </span>
        <SerialPublisherSelector
          media="manga"
          inputId="manga-filter-publisher"
          isMulti
          value={filters.publisher}
          onChange={(publisher) => update({ publisher })}
        />

        <label className="flex items-center space-x-2">
          <input
            type="checkbox"
            checked={
              filters.licensedEn === 'true' || filters.printOnly === 'true'
            }
            onChange={(e) =>
              update(
                e.target.checked
                  ? { licensedEn: 'true' }
                  : { licensedEn: undefined, printOnly: undefined }
              )
            }
          />
          <span>{intl.formatMessage(messages.licensedEn)}</span>
        </label>
        <label className="ml-6 flex items-center space-x-2">
          <input
            type="checkbox"
            checked={filters.printOnly === 'true'}
            onChange={(e) =>
              update(
                e.target.checked
                  ? { licensedEn: 'true', printOnly: 'true' }
                  : { printOnly: undefined }
              )
            }
          />
          <span>{intl.formatMessage(messages.printOnly)}</span>
        </label>
        <label className="flex items-center space-x-2">
          <input
            type="checkbox"
            checked={filters.animeExists === 'true'}
            onChange={(e) =>
              update({ animeExists: e.target.checked ? 'true' : undefined })
            }
          />
          <span>{intl.formatMessage(messages.animeExists)}</span>
        </label>

        <span className="text-lg font-semibold">
          {intl.formatMessage(messages.contentRating)}
        </span>
        <ChipSelect
          inputId="manga-filter-content-rating"
          options={options(CONTENT_RATINGS)}
          value={ratings.join(',')}
          placeholder={intl.formatMessage(messages.safe)}
          onChange={(value) =>
            update({ contentRating: contentRatingValue(splitKeys(value)) })
          }
        />

        <div className="pt-4">
          <Button
            className="w-full"
            disabled={count === 0}
            onClick={() => {
              update(clearedSerialFilters('manga'));
              onClose();
            }}
          >
            <XCircleIcon />
            <span>{intl.formatMessage(messages.clearfilters)}</span>
          </Button>
        </div>
      </div>
    </SlideOver>
  );
};

export default MangaFilterSlideover;
