import Button from '@app/components/Common/Button';
import MultiRangeSlider from '@app/components/Common/MultiRangeSlider';
import SlideOver from '@app/components/Common/SlideOver';
import {
  ChipSelect,
  SerialPublisherSelector,
  type SerialOption,
} from '@app/components/Serials/SerialSelectors';
import {
  COLLECTED_CHOICE,
  COMIC_SERIES_TYPES,
  SERIAL_FILTER_BOUNDS,
  clearedSerialFilters,
  countSerialFilters,
  joinKeys,
  rangeValue,
  seriesTypeChoices,
  seriesTypeValue,
  splitKeys,
} from '@app/components/Serials/serials';
import { useBatchUpdateQueryParams } from '@app/hooks/useUpdateQueryParams';
import defineMessages from '@app/utils/defineMessages';
import { XCircleIcon } from '@heroicons/react/24/outline';
import type { ComicGenre, ComicImprint } from '@server/serials/api/scriptorium';
import { useMemo } from 'react';
import { useIntl } from 'react-intl';
import type { MultiValue } from 'react-select';
import Select from 'react-select';
import useSWR from 'swr';

const messages = defineMessages('components.Serials.ComicFilterSlideover', {
  filters: 'Filters',
  activefilters:
    '{count, plural, one {# Active Filter} other {# Active Filters}}',
  clearfilters: 'Clear Active Filters',
  publisher: 'Publisher',
  publisherName: 'Publisher name contains “{name}”',
  imprint: 'Imprint',
  anyImprint: 'Any imprint',
  seriesType: 'Series Type',
  defaultTypes: 'All but collected editions',
  status: 'Status',
  anyStatus: 'Any status',
  yearBegan: 'Year Began',
  yearText: 'Began {minValue}–{maxValue}',
  issues: 'Length (Issues)',
  issuesText: '{minValue}–{maxValue} issues',
  latestIssue: 'Latest Issue',
  anyTime: 'Any time',
  days30: 'In the last 30 days',
  days90: 'In the last 90 days',
  days365: 'In the last year',
  genres: 'Genres',
  anyGenre: 'Any genre',
  single_issue: 'Ongoing',
  limited_series: 'Limited Series',
  one_shot: 'One-Shot',
  annual: 'Annual',
  graphic_novel: 'Graphic Novel',
  digital_chapter: 'Digital',
  other: 'Other',
  collected: 'Collected Editions (TPB, HC, Omnibus)',
  ongoing: 'Ongoing',
  completed: 'Completed',
  cancelled: 'Cancelled',
  hiatus: 'Hiatus',
});

type MessageKey = keyof typeof messages;

const STATUSES = ['ongoing', 'completed', 'cancelled', 'hiatus'] as const;
const ACTIVE_WITHIN = [
  ['30', 'days30'],
  ['90', 'days90'],
  ['365', 'days365'],
] as const;

interface ComicFilterSlideoverProps {
  filters: Record<string, string>;
  show: boolean;
  onClose: () => void;
}

/**
 * The Comics section's filters (fork), laid out like the Books and Movies filter panels. No rating filters: Metron
 * has no ratings. Status, imprint and genres come from Metron series details, which fill in as the mirror seeds.
 */
const ComicFilterSlideover = ({
  filters,
  show,
  onClose,
}: ComicFilterSlideoverProps) => {
  const intl = useIntl();
  const update = useBatchUpdateQueryParams({});
  const currentYear = new Date().getFullYear();
  const { comicYearMin, issuesMin, issuesMax } = SERIAL_FILTER_BOUNDS;
  const { data: genres } = useSWR<ComicGenre[]>(
    show ? '/api/v1/comics/genres' : null
  );
  const { data: imprints } = useSWR<ComicImprint[]>(
    show
      ? `/api/v1/comics/imprints${
          filters.publisherId
            ? `?publisher=${encodeURIComponent(filters.publisherId)}`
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
  const imprintOptions = useMemo<SerialOption[]>(() => {
    const names = [...new Set((imprints ?? []).map((imprint) => imprint.name))];
    return names.map((name) => ({ value: name, label: name }));
  }, [imprints]);
  const options = (values: readonly string[]): SerialOption[] =>
    values.map((value) => ({
      value,
      label: intl.formatMessage(messages[value as MessageKey]),
    }));
  const selectedImprints = splitKeys(filters.imprint).map((name) => ({
    value: name,
    label:
      imprintOptions.find((option) => option.value === name)?.label ?? name,
  }));

  const yearFrom = Number(filters.yearFrom ?? comicYearMin);
  const yearTo = Number(filters.yearTo ?? currentYear);
  const count = countSerialFilters('comics', filters);

  return (
    <SlideOver
      show={show}
      title={intl.formatMessage(messages.filters)}
      subText={intl.formatMessage(messages.activefilters, { count })}
      onClose={() => onClose()}
    >
      <div className="flex flex-col space-y-4">
        <span className="text-lg font-semibold">
          {intl.formatMessage(messages.publisher)}
        </span>
        <SerialPublisherSelector
          media="comics"
          inputId="comic-filter-publisher"
          isMulti
          value={filters.publisherId}
          onChange={(publisherId) =>
            // Imprints belong to publishers: a new choice of publishers drops the imprints.
            update({ publisherId, imprint: undefined, publisher: undefined })
          }
        />
        {filters.publisher && (
          <span className="text-xs text-gray-400">
            {intl.formatMessage(messages.publisherName, {
              name: filters.publisher,
            })}
          </span>
        )}

        <span className="text-lg font-semibold">
          {intl.formatMessage(messages.imprint)}
        </span>
        <Select<SerialOption, true>
          isMulti
          className="react-select-container"
          classNamePrefix="react-select"
          inputId="comic-filter-imprint"
          options={imprintOptions}
          value={selectedImprints}
          placeholder={intl.formatMessage(messages.anyImprint)}
          onChange={(value: MultiValue<SerialOption>) =>
            update({ imprint: joinKeys(value.map((option) => option.value)) })
          }
        />

        <span className="text-lg font-semibold">
          {intl.formatMessage(messages.seriesType)}
        </span>
        <ChipSelect
          inputId="comic-filter-series-type"
          options={options([...COMIC_SERIES_TYPES, COLLECTED_CHOICE])}
          value={joinKeys(seriesTypeChoices(filters.seriesType))}
          placeholder={intl.formatMessage(messages.defaultTypes)}
          onChange={(value) =>
            update({ seriesType: seriesTypeValue(splitKeys(value)) })
          }
        />

        <span className="text-lg font-semibold">
          {intl.formatMessage(messages.status)}
        </span>
        <ChipSelect
          inputId="comic-filter-status"
          options={options(STATUSES)}
          value={filters.status}
          placeholder={intl.formatMessage(messages.anyStatus)}
          onChange={(status) => update({ status })}
        />

        <span className="text-lg font-semibold">
          {intl.formatMessage(messages.yearBegan)}
        </span>
        <div className="relative z-0">
          <MultiRangeSlider
            min={comicYearMin}
            max={currentYear}
            defaultMinValue={yearFrom}
            defaultMaxValue={yearTo}
            onUpdateMin={(min) =>
              update({
                yearFrom: rangeValue(min, comicYearMin),
                year: undefined,
              })
            }
            onUpdateMax={(max) =>
              update({ yearTo: rangeValue(max, currentYear), year: undefined })
            }
            subText={intl.formatMessage(messages.yearText, {
              minValue: yearFrom,
              maxValue: yearTo,
            })}
          />
        </div>

        <span className="text-lg font-semibold">
          {intl.formatMessage(messages.issues)}
        </span>
        <div className="relative z-0">
          <MultiRangeSlider
            min={issuesMin}
            max={issuesMax}
            defaultMinValue={Number(filters.issuesMin ?? issuesMin)}
            defaultMaxValue={Number(filters.issuesMax ?? issuesMax)}
            onUpdateMin={(min) =>
              update({ issuesMin: rangeValue(min, issuesMin) })
            }
            onUpdateMax={(max) =>
              update({ issuesMax: rangeValue(max, issuesMax) })
            }
            subText={intl.formatMessage(messages.issuesText, {
              minValue: filters.issuesMin ?? issuesMin,
              maxValue: filters.issuesMax ?? `${issuesMax}+`,
            })}
          />
        </div>

        <label
          htmlFor="comic-filter-latest-issue"
          className="text-lg font-semibold"
        >
          {intl.formatMessage(messages.latestIssue)}
        </label>
        <select
          id="comic-filter-latest-issue"
          value={filters.activeWithin ?? ''}
          onChange={(e) =>
            update({ activeWithin: e.target.value || undefined })
          }
        >
          <option value="">{intl.formatMessage(messages.anyTime)}</option>
          {ACTIVE_WITHIN.map(([days, label]) => (
            <option key={days} value={days}>
              {intl.formatMessage(messages[label])}
            </option>
          ))}
        </select>

        <span className="text-lg font-semibold">
          {intl.formatMessage(messages.genres)}
        </span>
        <Select<SerialOption, true>
          isMulti
          className="react-select-container"
          classNamePrefix="react-select"
          inputId="comic-filter-genres"
          options={genreOptions}
          value={genreOptions.filter((option) =>
            splitKeys(filters.genre).includes(option.value)
          )}
          placeholder={intl.formatMessage(messages.anyGenre)}
          onChange={(value: MultiValue<SerialOption>) =>
            update({ genre: joinKeys(value.map((option) => option.value)) })
          }
        />

        <div className="pt-4">
          <Button
            className="w-full"
            disabled={count === 0}
            onClick={() => {
              update(clearedSerialFilters('comics'));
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

export default ComicFilterSlideover;
