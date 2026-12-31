import Button from '@app/components/Common/Button';
import SlideOver from '@app/components/Common/SlideOver';
import {
  countSerialFilters,
  SERIAL_FILTER_KEYS,
  serialBase,
  type SerialMedia,
} from '@app/components/Serials/serials';
import { useBatchUpdateQueryParams } from '@app/hooks/useUpdateQueryParams';
import defineMessages from '@app/utils/defineMessages';
import { XCircleIcon } from '@heroicons/react/24/outline';
import type { MangaTag } from '@server/serials/api/scriptorium';
import { useIntl } from 'react-intl';
import type { MultiValue } from 'react-select';
import Select from 'react-select';
import useSWR from 'swr';

const messages = defineMessages('components.Serials.SerialFilterSlideover', {
  filters: 'Filters',
  activefilters:
    '{count, plural, one {# Active Filter} other {# Active Filters}}',
  clearfilters: 'Clear Active Filters',
  genres: 'Genres',
  anyGenre: 'Any genre',
  format: 'Format',
  status: 'Status',
  any: 'Any',
  firstPublished: 'First published',
  from: 'From',
  to: 'To',
  ratingMin: 'Minimum rating (0–100)',
  publisher: 'Publisher',
  publisherHint: 'As Metron spells it, e.g. Marvel, DC Comics, Image',
  yearBegan: 'Year the series began',
  manga: 'Manga',
  manhwa: 'Manhwa',
  manhua: 'Manhua',
  novel: 'Light Novel',
  oel: 'OEL',
  releasing: 'Releasing',
  completed: 'Completed',
  hiatus: 'Hiatus',
  cancelled: 'Cancelled',
  upcoming: 'Upcoming',
});

const FORMATS = ['manga', 'manhwa', 'manhua', 'novel', 'oel'] as const;
const STATUSES = [
  'releasing',
  'completed',
  'hiatus',
  'cancelled',
  'upcoming',
] as const;

interface Option {
  value: string;
  label: string;
}

interface SerialFilterSlideoverProps {
  media: SerialMedia;
  filters: Record<string, string>;
  show: boolean;
  onClose: () => void;
}

const SerialFilterSlideover = ({
  media,
  filters,
  show,
  onClose,
}: SerialFilterSlideoverProps) => {
  const intl = useIntl();
  const update = useBatchUpdateQueryParams({});
  const { data: genres } = useSWR<MangaTag[]>(
    show && media === 'manga' ? `${serialBase(media)}/genres` : null
  );
  const genreOptions: Option[] = (genres ?? []).map((genre) => ({
    value: String(genre.id),
    label: genre.name,
  }));
  const selectedGenres = (filters.genre ?? '').split(',').filter(Boolean);

  // Text and number fields apply when they lose focus, so typing does not refetch every keystroke.
  const field = (key: string, label: string, type: 'text' | 'number') => (
    <label className="flex flex-col space-y-1">
      <span className="text-sm text-gray-300">{label}</span>
      <input
        key={`${key}-${filters[key] ?? ''}`}
        type={type}
        defaultValue={filters[key] ?? ''}
        onBlur={(e) => update({ [key]: e.target.value.trim() || undefined })}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.currentTarget.blur();
          }
        }}
        data-testid={`serial-filter-${key}`}
      />
    </label>
  );

  const choice = (
    key: string,
    label: string,
    values: readonly (keyof typeof messages)[]
  ) => (
    <label className="flex flex-col space-y-1">
      <span className="text-lg font-semibold">{label}</span>
      <select
        value={filters[key] ?? ''}
        onChange={(e) => update({ [key]: e.target.value || undefined })}
      >
        <option value="">{intl.formatMessage(messages.any)}</option>
        {values.map((value) => (
          <option key={value} value={value}>
            {intl.formatMessage(messages[value])}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <SlideOver
      show={show}
      title={intl.formatMessage(messages.filters)}
      subText={intl.formatMessage(messages.activefilters, {
        count: countSerialFilters(media, filters),
      })}
      onClose={() => onClose()}
    >
      <div className="flex flex-col space-y-4">
        {media === 'manga' ? (
          <>
            <span className="text-lg font-semibold">
              {intl.formatMessage(messages.genres)}
            </span>
            <Select<Option, true>
              isMulti
              className="react-select-container"
              classNamePrefix="react-select"
              inputId="serial-filter-genres"
              options={genreOptions}
              value={genreOptions.filter((option) =>
                selectedGenres.includes(option.value)
              )}
              placeholder={intl.formatMessage(messages.anyGenre)}
              onChange={(value: MultiValue<Option>) =>
                update({
                  genre:
                    value.map((option) => option.value).join(',') || undefined,
                })
              }
            />
            {choice('format', intl.formatMessage(messages.format), FORMATS)}
            {choice('status', intl.formatMessage(messages.status), STATUSES)}
            <span className="text-lg font-semibold">
              {intl.formatMessage(messages.firstPublished)}
            </span>
            <div className="grid grid-cols-2 gap-2">
              {field('yearFrom', intl.formatMessage(messages.from), 'number')}
              {field('yearTo', intl.formatMessage(messages.to), 'number')}
            </div>
            {field(
              'ratingMin',
              intl.formatMessage(messages.ratingMin),
              'number'
            )}
          </>
        ) : (
          <>
            {field('publisher', intl.formatMessage(messages.publisher), 'text')}
            <span className="text-xs text-gray-400">
              {intl.formatMessage(messages.publisherHint)}
            </span>
            {field('year', intl.formatMessage(messages.yearBegan), 'number')}
          </>
        )}
        <div className="pt-4">
          <Button
            className="w-full"
            disabled={countSerialFilters(media, filters) === 0}
            onClick={() => {
              update(
                Object.fromEntries(
                  SERIAL_FILTER_KEYS[media].map((key) => [key, undefined])
                )
              );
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

export default SerialFilterSlideover;
