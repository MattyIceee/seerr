import {
  BOOK_FILTER_BOUNDS,
  clearedBookFilters,
  countActiveBookFilters,
  joinKeys,
  rangeValue,
  splitKeys,
  type BookFilterKey,
  type BookFilters,
} from '@app/components/Books/bookFilters';
import Button from '@app/components/Common/Button';
import MultiRangeSlider from '@app/components/Common/MultiRangeSlider';
import SlideOver from '@app/components/Common/SlideOver';
import { useBatchUpdateQueryParams } from '@app/hooks/useUpdateQueryParams';
import defineMessages from '@app/utils/defineMessages';
import { XCircleIcon } from '@heroicons/react/24/outline';
import type { ScriptoriumDiscoverVocabulary } from '@server/books/api/scriptorium';
import { useMemo } from 'react';
import { useIntl } from 'react-intl';
import type { MultiValue } from 'react-select';
import Select from 'react-select';
import useSWR from 'swr';

const messages = defineMessages('components.Books.BookFilterSlideover', {
  filters: 'Filters',
  activefilters:
    '{count, plural, one {# Active Filter} other {# Active Filters}}',
  genres: 'Genres',
  moods: 'Moods',
  anyGenre: 'Any genre',
  anyMood: 'Any mood',
  format: 'Format',
  anyFormat: 'Any format',
  audiobook: 'Audiobook',
  ebook: 'Ebook',
  releaseYear: 'Release Year',
  yearText: 'Released {minValue}–{maxValue}',
  rating: 'Minimum Rating',
  anyRating: 'Any rating',
  ratingOption: '{rating}+ stars',
  ratingsCount: 'Minimum Number of Ratings',
  anyCount: 'Any number',
  countOption: '{count}+ ratings',
  pages: 'Length (Pages)',
  pagesText: '{minValue}–{maxValue} pages',
  audioHours: 'Length (Hours)',
  hoursText: '{minValue}–{maxValue} hours',
  includeComics: 'Include comics & manga',
  includeCompilations: 'Include compilations & box sets',
  clearfilters: 'Clear Active Filters',
});

const RATING_OPTIONS = ['2.5', '3', '3.5', '4', '4.5'];
const RATINGS_COUNT_OPTIONS = ['25', '100', '500', '1000'];

type Option = { label: string; value: string };

type BookFilterSlideoverProps = {
  show: boolean;
  onClose: () => void;
  filters: BookFilters;
};

const BookFilterSlideover = ({
  show,
  onClose,
  filters,
}: BookFilterSlideoverProps) => {
  const intl = useIntl();
  const batchUpdateQueryParams = useBatchUpdateQueryParams({});
  const update = (items: Partial<Record<BookFilterKey, string | undefined>>) =>
    batchUpdateQueryParams(items);
  const { data: vocabulary } = useSWR<ScriptoriumDiscoverVocabulary>(
    show ? '/api/v1/book/discover/vocabulary' : null
  );
  const currentYear = new Date().getFullYear();

  const genreOptions = useMemo<Option[]>(
    () =>
      (vocabulary?.genres ?? []).map(({ key, label }) => ({
        value: key,
        label,
      })),
    [vocabulary]
  );
  const moodOptions = useMemo<Option[]>(
    () =>
      (vocabulary?.moods ?? []).map(({ key, label }) => ({
        value: key,
        label,
      })),
    [vocabulary]
  );
  const selected = (options: Option[], value?: string) =>
    options.filter((option) => splitKeys(value).includes(option.value));
  const onKeys = (key: 'genres' | 'moods') => (value: MultiValue<Option>) =>
    update({ [key]: joinKeys(value.map((option) => option.value)) });

  const yearFrom = Number(filters.yearFrom ?? BOOK_FILTER_BOUNDS.yearMin);
  const yearTo = Number(filters.yearTo ?? currentYear);
  const isAudiobook = filters.format === 'audiobook';

  return (
    <SlideOver
      show={show}
      title={intl.formatMessage(messages.filters)}
      subText={intl.formatMessage(messages.activefilters, {
        count: countActiveBookFilters(filters),
      })}
      onClose={() => onClose()}
    >
      <div className="flex flex-col space-y-4">
        <span className="text-lg font-semibold">
          {intl.formatMessage(messages.genres)}
        </span>
        <Select<Option, true>
          isMulti
          className="react-select-container"
          classNamePrefix="react-select"
          inputId="book-filter-genres"
          options={genreOptions}
          value={selected(genreOptions, filters.genres)}
          placeholder={intl.formatMessage(messages.anyGenre)}
          onChange={onKeys('genres')}
        />

        <span className="text-lg font-semibold">
          {intl.formatMessage(messages.moods)}
        </span>
        <Select<Option, true>
          isMulti
          className="react-select-container"
          classNamePrefix="react-select"
          inputId="book-filter-moods"
          options={moodOptions}
          value={selected(moodOptions, filters.moods)}
          placeholder={intl.formatMessage(messages.anyMood)}
          onChange={onKeys('moods')}
        />

        <label htmlFor="book-filter-format" className="text-lg font-semibold">
          {intl.formatMessage(messages.format)}
        </label>
        <select
          id="book-filter-format"
          value={filters.format ?? ''}
          onChange={(e) =>
            // Length bounds are per format; drop the other format's range.
            update({
              format: e.target.value || undefined,
              pagesMin: undefined,
              pagesMax: undefined,
              audioHoursMin: undefined,
              audioHoursMax: undefined,
            })
          }
        >
          <option value="">{intl.formatMessage(messages.anyFormat)}</option>
          <option value="audiobook">
            {intl.formatMessage(messages.audiobook)}
          </option>
          <option value="ebook">{intl.formatMessage(messages.ebook)}</option>
        </select>

        <span className="text-lg font-semibold">
          {intl.formatMessage(messages.releaseYear)}
        </span>
        <div className="relative z-0">
          <MultiRangeSlider
            min={BOOK_FILTER_BOUNDS.yearMin}
            max={currentYear}
            defaultMinValue={yearFrom}
            defaultMaxValue={yearTo}
            onUpdateMin={(min) =>
              update({ yearFrom: rangeValue(min, BOOK_FILTER_BOUNDS.yearMin) })
            }
            onUpdateMax={(max) => update({ yearTo: rangeValue(max, currentYear) })}
            subText={intl.formatMessage(messages.yearText, {
              minValue: yearFrom,
              maxValue: yearTo,
            })}
          />
        </div>

        <label htmlFor="book-filter-rating" className="text-lg font-semibold">
          {intl.formatMessage(messages.rating)}
        </label>
        <select
          id="book-filter-rating"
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
          htmlFor="book-filter-ratings-count"
          className="text-lg font-semibold"
        >
          {intl.formatMessage(messages.ratingsCount)}
        </label>
        <select
          id="book-filter-ratings-count"
          value={filters.ratingsMin ?? ''}
          onChange={(e) => update({ ratingsMin: e.target.value || undefined })}
        >
          <option value="">{intl.formatMessage(messages.anyCount)}</option>
          {RATINGS_COUNT_OPTIONS.map((count) => (
            <option key={count} value={count}>
              {intl.formatMessage(messages.countOption, { count })}
            </option>
          ))}
        </select>

        {isAudiobook ? (
          <>
            <span className="text-lg font-semibold">
              {intl.formatMessage(messages.audioHours)}
            </span>
            <div className="relative z-0">
              <MultiRangeSlider
                min={0}
                max={BOOK_FILTER_BOUNDS.audioHoursMax}
                defaultMinValue={Number(filters.audioHoursMin ?? 0)}
                defaultMaxValue={Number(
                  filters.audioHoursMax ?? BOOK_FILTER_BOUNDS.audioHoursMax
                )}
                onUpdateMin={(min) =>
                  update({ audioHoursMin: rangeValue(min, 0) })
                }
                onUpdateMax={(max) =>
                  update({
                    audioHoursMax: rangeValue(
                      max,
                      BOOK_FILTER_BOUNDS.audioHoursMax
                    ),
                  })
                }
                subText={intl.formatMessage(messages.hoursText, {
                  minValue: filters.audioHoursMin ?? 0,
                  maxValue:
                    filters.audioHoursMax ??
                    `${BOOK_FILTER_BOUNDS.audioHoursMax}+`,
                })}
              />
            </div>
          </>
        ) : (
          <>
            <span className="text-lg font-semibold">
              {intl.formatMessage(messages.pages)}
            </span>
            <div className="relative z-0">
              <MultiRangeSlider
                min={0}
                max={BOOK_FILTER_BOUNDS.pagesMax}
                defaultMinValue={Number(filters.pagesMin ?? 0)}
                defaultMaxValue={Number(
                  filters.pagesMax ?? BOOK_FILTER_BOUNDS.pagesMax
                )}
                onUpdateMin={(min) => update({ pagesMin: rangeValue(min, 0) })}
                onUpdateMax={(max) =>
                  update({
                    pagesMax: rangeValue(max, BOOK_FILTER_BOUNDS.pagesMax),
                  })
                }
                subText={intl.formatMessage(messages.pagesText, {
                  minValue: filters.pagesMin ?? 0,
                  maxValue:
                    filters.pagesMax ?? `${BOOK_FILTER_BOUNDS.pagesMax}+`,
                })}
              />
            </div>
          </>
        )}

        <label className="flex items-center space-x-2">
          <input
            type="checkbox"
            checked={filters.includeComics === 'true'}
            onChange={(e) =>
              update({ includeComics: e.target.checked ? 'true' : undefined })
            }
          />
          <span>{intl.formatMessage(messages.includeComics)}</span>
        </label>
        <label className="flex items-center space-x-2">
          <input
            type="checkbox"
            checked={filters.includeCompilations === 'true'}
            onChange={(e) =>
              update({
                includeCompilations: e.target.checked ? 'true' : undefined,
              })
            }
          />
          <span>{intl.formatMessage(messages.includeCompilations)}</span>
        </label>

        <div className="pt-4">
          <Button
            className="w-full"
            disabled={countActiveBookFilters(filters) === 0}
            onClick={() => {
              batchUpdateQueryParams(clearedBookFilters());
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

export default BookFilterSlideover;
