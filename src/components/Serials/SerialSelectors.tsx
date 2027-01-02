import { joinKeys, splitKeys } from '@app/components/Serials/serials';
import defineMessages from '@app/utils/defineMessages';
import type {
  ComicGenre,
  ComicPublisher,
  MangaPublisherSummary,
  MangaTag,
} from '@server/serials/api/scriptorium';
import axios from 'axios';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useIntl } from 'react-intl';
import type { MultiValue, SingleValue } from 'react-select';
import Select from 'react-select';
import AsyncSelect from 'react-select/async';
import useSWR from 'swr';

const messages = defineMessages('components.Serials.SerialSelectors', {
  searchTags: 'Search genres and tags…',
  searchPublishers: 'Search publishers…',
  searchGenres: 'Search genres…',
  starttyping: 'Starting typing to search.',
  nooptions: 'No results.',
  seriesCount: '{count, plural, one {# series} other {# series}}',
  digital: 'Digital',
  physical: 'Print',
  both: 'Print & digital',
});

export interface SerialOption {
  value: string;
  label: string;
  /** Shown under the label in the menu (a tag's path, a publisher's count). */
  hint?: string;
}

const formatOption = (
  option: SerialOption,
  { context }: { context: 'menu' | 'value' }
) =>
  context === 'menu' && option.hint ? (
    <div className="flex flex-col">
      <span>{option.label}</span>
      <span className="text-xs text-gray-400">{option.hint}</span>
    </div>
  ) : (
    option.label
  );

interface ChipSelectProps {
  inputId: string;
  options: SerialOption[];
  /** Comma-separated chosen values. */
  value?: string;
  placeholder: string;
  onChange: (value: string | undefined) => void;
}

/** A fixed choice list as removable chips (react-select multi, like the Series status filter). */
export const ChipSelect = ({
  inputId,
  options,
  value,
  placeholder,
  onChange,
}: ChipSelectProps) => (
  <Select<SerialOption, true>
    isMulti
    isSearchable={false}
    className="react-select-container"
    classNamePrefix="react-select"
    inputId={inputId}
    options={options}
    value={options.filter((option) => splitKeys(value).includes(option.value))}
    placeholder={placeholder}
    onChange={(chosen: MultiValue<SerialOption>) =>
      onChange(joinKeys(chosen.map((option) => option.value)))
    }
  />
);

type Lookup = (params: Record<string, string>) => Promise<SerialOption[]>;

interface AsyncLookupProps {
  inputId: string;
  isMulti?: boolean;
  /** Comma-separated chosen IDs. */
  value?: string;
  /** Extra lookup parameters (content rating); the menu reloads when they change. */
  params?: Record<string, string>;
  onChange: (value: string | undefined) => void;
}

/** An ID picker with typeahead, whose saved IDs are looked up for their labels (like `KeywordSelector`). */
const AsyncLookup = ({
  inputId,
  isMulti,
  value,
  params = {},
  onChange,
  lookup,
  placeholder,
}: AsyncLookupProps & { lookup: Lookup; placeholder: string }) => {
  const intl = useIntl();
  const [selected, setSelectedState] = useState<SerialOption[]>([]);
  const known = useRef<SerialOption[]>([]);
  const setSelected = (options: SerialOption[]) => {
    known.current = options;
    setSelectedState(options);
  };
  const paramKey = JSON.stringify(params);

  useEffect(() => {
    const ids = splitKeys(value);
    const keep = (options: SerialOption[]) => {
      known.current = options;
      setSelectedState(options);
    };
    if (
      ids.every((id) => known.current.some((option) => option.value === id))
    ) {
      keep(known.current.filter((option) => ids.includes(option.value)));
      return;
    }
    // A saved link or slider: look up the labels of its IDs.
    let cancelled = false;
    lookup({ ids: ids.join(',') })
      .then((options) => {
        if (!cancelled) {
          keep(
            ids
              .map((id) => options.find((option) => option.value === id))
              .filter((option): option is SerialOption => !!option)
          );
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [value, lookup]);

  return (
    <AsyncSelect<SerialOption, boolean>
      key={paramKey}
      inputId={inputId}
      isMulti={isMulti}
      isClearable={!isMulti}
      className="react-select-container"
      classNamePrefix="react-select"
      cacheOptions
      noOptionsMessage={({ inputValue }) =>
        inputValue === ''
          ? intl.formatMessage(messages.starttyping)
          : intl.formatMessage(messages.nooptions)
      }
      value={isMulti ? selected : (selected[0] ?? null)}
      loadOptions={(inputValue: string) =>
        inputValue.trim() === ''
          ? Promise.resolve([])
          : lookup({ ...params, q: inputValue.trim() })
      }
      formatOptionLabel={formatOption}
      placeholder={placeholder}
      onChange={(chosen) => {
        const list = isMulti
          ? [...(chosen as MultiValue<SerialOption>)]
          : chosen
            ? [chosen as NonNullable<SingleValue<SerialOption>>]
            : [];
        setSelected(list);
        onChange(joinKeys(list.map((option) => option.value)));
      }}
    />
  );
};

const lookupTags: Lookup = async (params) => {
  const { data } = await axios.get<MangaTag[]>('/api/v1/manga/tags', {
    params: { limit: 30, ...params },
  });
  return data.map((tag) => ({
    value: String(tag.id),
    label: tag.name,
    hint: tag.path?.replace(/ > /g, ' › ') ?? undefined,
  }));
};

/** Manga genres and tags in one typeahead (MangaBaka's tree; tags with enough series, content-rating aware). */
export const SerialTagSelector = (props: AsyncLookupProps) => {
  const intl = useIntl();
  return (
    <AsyncLookup
      {...props}
      lookup={lookupTags}
      placeholder={intl.formatMessage(messages.searchTags)}
    />
  );
};

/** A manga or comic publisher picker with typeahead (MangaBaka or Metron publishers, with series counts). */
export const SerialPublisherSelector = ({
  media,
  ...props
}: AsyncLookupProps & { media: 'manga' | 'comics' }) => {
  const intl = useIntl();
  const lookup = useMemo<Lookup>(
    () =>
      media === 'manga'
        ? async (params) => {
            const { data } = await axios.get<MangaPublisherSummary[]>(
              '/api/v1/manga/publishers',
              { params }
            );
            return data.map((publisher) => ({
              value: String(publisher.id),
              label: publisher.name,
              hint: [
                publisher.medium
                  ? intl.formatMessage(messages[publisher.medium])
                  : null,
                intl.formatMessage(messages.seriesCount, {
                  count: publisher.seriesCount,
                }),
              ]
                .filter(Boolean)
                .join(' · '),
            }));
          }
        : async (params) => {
            const { data } = await axios.get<ComicPublisher[]>(
              '/api/v1/comics/publishers',
              { params }
            );
            return data.map((publisher) => ({
              value: String(publisher.id),
              label: publisher.name,
              hint: intl.formatMessage(messages.seriesCount, {
                count: publisher.seriesCount,
              }),
            }));
          },
    [media, intl]
  );
  return (
    <AsyncLookup
      {...props}
      lookup={lookup}
      placeholder={intl.formatMessage(messages.searchPublishers)}
    />
  );
};

/** One Metron genre (the list is short, so no typeahead), like the TMDB genre slider picker. */
export const ComicGenreSelector = ({
  inputId,
  value,
  onChange,
}: {
  inputId: string;
  value?: string;
  onChange: (value: string | undefined) => void;
}) => {
  const intl = useIntl();
  const { data } = useSWR<ComicGenre[]>('/api/v1/comics/genres');
  const options = (data ?? []).map((genre) => ({
    value: String(genre.id),
    label: genre.name,
    hint: intl.formatMessage(messages.seriesCount, {
      count: genre.seriesCount,
    }),
  }));
  return (
    <Select<SerialOption, false>
      inputId={inputId}
      isClearable
      className="react-select-container"
      classNamePrefix="react-select"
      options={options}
      value={options.find((option) => option.value === value) ?? null}
      formatOptionLabel={formatOption}
      placeholder={intl.formatMessage(messages.searchGenres)}
      onChange={(chosen) => onChange(chosen?.value)}
    />
  );
};
