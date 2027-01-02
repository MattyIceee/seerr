import BookListSlider from '@app/components/Books/BookListSlider';
import { getBookListTitle } from '@app/components/Books/bookList';
import Button from '@app/components/Common/Button';
import Tooltip from '@app/components/Common/Tooltip';
import { sliderTitles } from '@app/components/Discover/constants';
import MediaSlider from '@app/components/MediaSlider';
import { WatchProviderSelector } from '@app/components/Selector';
import SerialListSlider from '@app/components/Serials/SerialListSlider';
import {
  ComicGenreSelector,
  SerialPublisherSelector,
  SerialTagSelector,
} from '@app/components/Serials/SerialSelectors';
import SerialSlider from '@app/components/Serials/SerialSlider';
import {
  queryString,
  serialSliderQuery,
} from '@app/components/Serials/serialSliders';
import { encodeURIExtraParams } from '@app/hooks/useDiscover';
import useSettings from '@app/hooks/useSettings';
import useToasts from '@app/hooks/useToasts';
import defineMessages from '@app/utils/defineMessages';
import type {
  TmdbCompanySearchResponse,
  TmdbGenre,
  TmdbKeywordSearchResponse,
} from '@server/api/themoviedb/interfaces';
import type { ScriptoriumListSummary } from '@server/books/api/scriptorium';
import { DiscoverSliderType } from '@server/constants/discover';
import type DiscoverSlider from '@server/entity/DiscoverSlider';
import type { GenreSliderItem } from '@server/interfaces/api/discoverInterfaces';
import type { Keyword, ProductionCompany } from '@server/models/common';
import type { SerialListSummary } from '@server/serials/api/scriptorium';
import axios from 'axios';
import { Field, Form, Formik } from 'formik';
import { useCallback, useEffect, useState } from 'react';
import { useIntl } from 'react-intl';
import AsyncSelect from 'react-select/async';
import useSWR from 'swr';
import * as Yup from 'yup';

const messages = defineMessages('components.Discover.CreateSlider', {
  addSlider: 'Add Slider',
  editSlider: 'Edit Slider',
  slidernameplaceholder: 'Slider Name',
  providetmdbkeywordid: 'Provide a TMDB Keyword ID',
  providetmdbgenreid: 'Provide a TMDB Genre ID',
  providetmdbsearch: 'Provide a search query',
  providetmdbstudio: 'Provide TMDB Studio ID',
  providetmdbnetwork: 'Provide TMDB Network ID',
  addsuccess: 'Created new slider and saved discover customization settings.',
  addfail: 'Failed to create new slider.',
  editsuccess: 'Edited slider and saved discover customization settings.',
  editfail: 'Failed to edit slider.',
  needresults: 'You need to have at least 1 result.',
  validationDatarequired: 'You must provide a data value.',
  validationTitlerequired: 'You must provide a title.',
  addcustomslider: 'Create Custom Slider',
  searchKeywords: 'Search keywords…',
  searchGenres: 'Search genres…',
  searchStudios: 'Search studios…',
  starttyping: 'Starting typing to search.',
  nooptions: 'No results.',
  selectbooklist: 'Select a book list',
  booklistsloadfailed: 'Unable to load book lists.',
  selectseriallist: 'Select a list',
  seriallistsloadfailed: 'Unable to load the lists.',
});

type CreateSliderProps = {
  onCreate: () => void;
  slider?: Partial<DiscoverSlider>;
};

type CreateOption = {
  type: DiscoverSliderType;
  title: string;
  dataUrl: string;
  params?: string;
  titlePlaceholderText: string;
  dataPlaceholderText?: string;
};

const CreateSlider = ({ onCreate, slider }: CreateSliderProps) => {
  const intl = useIntl();
  const { addToast } = useToasts();
  const settings = useSettings();
  const {
    data: bookLists,
    error: bookListsError,
    isLoading: bookListsLoading,
  } = useSWR<ScriptoriumListSummary[]>(
    settings.currentSettings.booksEnabled ? '/api/v1/book/lists' : null
  );
  // Fork: manga and comic lists (scriptorium) as custom sliders, like book lists.
  const { data: mangaLists, error: mangaListsError } = useSWR<
    SerialListSummary[]
  >(settings.currentSettings.mangaEnabled ? '/api/v1/manga/lists' : null);
  const { data: comicLists, error: comicListsError } = useSWR<
    SerialListSummary[]
  >(settings.currentSettings.comicsEnabled ? '/api/v1/comics/lists' : null);
  const [resultCount, setResultCount] = useState(0);
  const [defaultDataValue, setDefaultDataValue] = useState<
    { label: string; value: number }[] | null
  >(null);

  useEffect(() => {
    if (slider) {
      const loadDefaultKeywords = async (): Promise<void> => {
        if (!slider.data) {
          return;
        }

        const keywords = await Promise.all(
          slider.data.split(',').map(async (keywordId) => {
            const keyword = await axios.get<Keyword | null>(
              `/api/v1/keyword/${keywordId}`
            );
            return keyword.data;
          })
        );

        const validKeywords: Keyword[] = keywords.filter(
          (keyword): keyword is Keyword => keyword !== null
        );

        setDefaultDataValue(
          validKeywords.map((keyword) => ({
            label: keyword.name,
            value: keyword.id,
          }))
        );
      };

      const loadDefaultGenre = async (): Promise<void> => {
        if (!slider.data) {
          return;
        }

        const response = await axios.get<TmdbGenre[]>(
          `/api/v1/genres/${
            slider.type === DiscoverSliderType.TMDB_MOVIE_GENRE ? 'movie' : 'tv'
          }`
        );

        const genre = response.data.find(
          (genre) => genre.id === Number(slider.data)
        );

        setDefaultDataValue([
          {
            label: genre?.name ?? '',
            value: genre?.id ?? 0,
          },
        ]);
      };

      const loadDefaultCompany = async (): Promise<void> => {
        if (!slider.data) {
          return;
        }

        const response = await axios.get<ProductionCompany>(
          `/api/v1/studio/${slider.data}`
        );

        const studio = response.data;

        setDefaultDataValue([
          {
            label: studio.name ?? '',
            value: studio.id ?? 0,
          },
        ]);
      };

      switch (slider.type) {
        case DiscoverSliderType.TMDB_MOVIE_KEYWORD:
        case DiscoverSliderType.TMDB_TV_KEYWORD:
          loadDefaultKeywords();
          break;
        case DiscoverSliderType.TMDB_MOVIE_GENRE:
        case DiscoverSliderType.TMDB_TV_GENRE:
          loadDefaultGenre();
          break;
        case DiscoverSliderType.TMDB_STUDIO:
          loadDefaultCompany();
          break;
      }
    }
  }, [slider]);

  const CreateSliderSchema = Yup.object().shape({
    title: Yup.string().required(
      intl.formatMessage(messages.validationTitlerequired)
    ),
    data: Yup.string().required(
      intl.formatMessage(messages.validationDatarequired)
    ),
  });

  const updateResultCount = useCallback(
    (count: number) => {
      setResultCount(count);
    },
    [setResultCount]
  );

  const loadKeywordOptions = async (inputValue: string) => {
    const results = await axios.get<TmdbKeywordSearchResponse>(
      '/api/v1/search/keyword',
      {
        params: {
          query: encodeURIExtraParams(inputValue),
        },
      }
    );

    return results.data.results.map((result) => ({
      label: result.name,
      value: result.id,
    }));
  };

  const loadCompanyOptions = async (inputValue: string) => {
    if (inputValue === '') {
      return [];
    }

    const results = await axios.get<TmdbCompanySearchResponse>(
      '/api/v1/search/company',
      {
        params: {
          query: encodeURIExtraParams(inputValue),
        },
      }
    );

    return results.data.results.map((result) => ({
      label: result.name,
      value: result.id,
    }));
  };

  const loadMovieGenreOptions = async () => {
    const results = await axios.get<GenreSliderItem[]>(
      '/api/v1/discover/genreslider/movie'
    );

    return results.data.map((result) => ({
      label: result.name,
      value: result.id,
    }));
  };

  const loadTvGenreOptions = async () => {
    const results = await axios.get<GenreSliderItem[]>(
      '/api/v1/discover/genreslider/tv'
    );

    return results.data.map((result) => ({
      label: result.name,
      value: result.id,
    }));
  };

  const options: CreateOption[] = [
    {
      type: DiscoverSliderType.TMDB_MOVIE_KEYWORD,
      title: intl.formatMessage(sliderTitles.tmdbmoviekeyword),
      dataUrl: '/api/v1/discover/movies',
      params: 'keywords=$value',
      titlePlaceholderText: intl.formatMessage(messages.slidernameplaceholder),
      dataPlaceholderText: intl.formatMessage(messages.providetmdbkeywordid),
    },
    {
      type: DiscoverSliderType.TMDB_TV_KEYWORD,
      title: intl.formatMessage(sliderTitles.tmdbtvkeyword),
      dataUrl: '/api/v1/discover/tv',
      params: 'keywords=$value',
      titlePlaceholderText: intl.formatMessage(messages.slidernameplaceholder),
      dataPlaceholderText: intl.formatMessage(messages.providetmdbkeywordid),
    },
    {
      type: DiscoverSliderType.TMDB_MOVIE_GENRE,
      title: intl.formatMessage(sliderTitles.tmdbmoviegenre),
      dataUrl: '/api/v1/discover/movies/genre/$value',
      titlePlaceholderText: intl.formatMessage(messages.slidernameplaceholder),
      dataPlaceholderText: intl.formatMessage(messages.providetmdbgenreid),
    },
    {
      type: DiscoverSliderType.TMDB_TV_GENRE,
      title: intl.formatMessage(sliderTitles.tmdbtvgenre),
      dataUrl: '/api/v1/discover/tv/genre/$value',
      titlePlaceholderText: intl.formatMessage(messages.slidernameplaceholder),
      dataPlaceholderText: intl.formatMessage(messages.providetmdbgenreid),
    },
    {
      type: DiscoverSliderType.TMDB_STUDIO,
      title: intl.formatMessage(sliderTitles.tmdbstudio),
      dataUrl: '/api/v1/discover/movies/studio/$value',
      titlePlaceholderText: intl.formatMessage(messages.slidernameplaceholder),
      dataPlaceholderText: intl.formatMessage(messages.providetmdbstudio),
    },
    {
      type: DiscoverSliderType.TMDB_NETWORK,
      title: intl.formatMessage(sliderTitles.tmdbnetwork),
      dataUrl: '/api/v1/discover/tv/network/$value',
      titlePlaceholderText: intl.formatMessage(messages.slidernameplaceholder),
      dataPlaceholderText: intl.formatMessage(messages.providetmdbnetwork),
    },
    {
      type: DiscoverSliderType.TMDB_SEARCH,
      title: intl.formatMessage(sliderTitles.tmdbsearch),
      dataUrl: '/api/v1/search',
      params: 'query=$value',
      titlePlaceholderText: intl.formatMessage(messages.slidernameplaceholder),
      dataPlaceholderText: intl.formatMessage(messages.providetmdbsearch),
    },
    {
      type: DiscoverSliderType.TMDB_MOVIE_STREAMING_SERVICES,
      title: intl.formatMessage(sliderTitles.tmdbmoviestreamingservices),
      dataUrl: '/api/v1/discover/movies',
      params: 'watchRegion=$regionValue&watchProviders=$providersValue',
      titlePlaceholderText: intl.formatMessage(messages.slidernameplaceholder),
    },
    {
      type: DiscoverSliderType.TMDB_TV_STREAMING_SERVICES,
      title: intl.formatMessage(sliderTitles.tmdbtvstreamingservices),
      dataUrl: '/api/v1/discover/tv',
      params: 'watchRegion=$regionValue&watchProviders=$providersValue',
      titlePlaceholderText: intl.formatMessage(messages.slidernameplaceholder),
    },
    ...(settings.currentSettings.booksEnabled
      ? [
          {
            type: DiscoverSliderType.BOOK_LIST,
            title: intl.formatMessage(sliderTitles.booklist),
            dataUrl: '/api/v1/book/lists/$value',
            titlePlaceholderText: intl.formatMessage(
              messages.slidernameplaceholder
            ),
          },
        ]
      : []),
    ...(settings.currentSettings.mangaEnabled
      ? [
          {
            type: DiscoverSliderType.MANGA_LIST,
            title: intl.formatMessage(sliderTitles.mangalist),
            dataUrl: '/api/v1/manga/lists/$value',
            titlePlaceholderText: intl.formatMessage(
              messages.slidernameplaceholder
            ),
          },
        ]
      : []),
    ...(settings.currentSettings.mangaEnabled
      ? [
          {
            type: DiscoverSliderType.MANGA_TAG,
            title: intl.formatMessage(sliderTitles.mangatag),
            dataUrl: '/api/v1/manga/discover',
            titlePlaceholderText: intl.formatMessage(
              messages.slidernameplaceholder
            ),
          },
          {
            type: DiscoverSliderType.MANGA_PUBLISHER,
            title: intl.formatMessage(sliderTitles.mangapublisher),
            dataUrl: '/api/v1/manga/discover',
            titlePlaceholderText: intl.formatMessage(
              messages.slidernameplaceholder
            ),
          },
        ]
      : []),
    ...(settings.currentSettings.comicsEnabled
      ? [
          {
            type: DiscoverSliderType.COMIC_LIST,
            title: intl.formatMessage(sliderTitles.comiclist),
            dataUrl: '/api/v1/comics/lists/$value',
            titlePlaceholderText: intl.formatMessage(
              messages.slidernameplaceholder
            ),
          },
          {
            type: DiscoverSliderType.COMIC_PUBLISHER,
            title: intl.formatMessage(sliderTitles.comicpublisher),
            dataUrl: '/api/v1/comics/discover',
            titlePlaceholderText: intl.formatMessage(
              messages.slidernameplaceholder
            ),
          },
          {
            type: DiscoverSliderType.COMIC_GENRE,
            title: intl.formatMessage(sliderTitles.comicgenre),
            dataUrl: '/api/v1/comics/discover',
            titlePlaceholderText: intl.formatMessage(
              messages.slidernameplaceholder
            ),
          },
        ]
      : []),
  ];

  return (
    <Formik
      initialValues={
        slider
          ? {
              sliderType: slider.type,
              title: slider.title,
              data: slider.data,
            }
          : {
              sliderType: DiscoverSliderType.TMDB_MOVIE_KEYWORD,
              title: '',
              data: '',
            }
      }
      validationSchema={CreateSliderSchema}
      enableReinitialize
      onSubmit={async (values, { resetForm }) => {
        try {
          if (slider) {
            await axios.put(`/api/v1/settings/discover/${slider.id}`, {
              type: Number(values.sliderType),
              title: values.title,
              data: values.data,
            });
          } else {
            await axios.post('/api/v1/settings/discover/add', {
              type: Number(values.sliderType),
              title: values.title,
              data: values.data,
            });
          }

          addToast(
            intl.formatMessage(
              slider ? messages.editsuccess : messages.addsuccess
            ),
            {
              appearance: 'success',
              autoDismiss: true,
            }
          );
          onCreate();
          resetForm();
        } catch {
          addToast(
            intl.formatMessage(slider ? messages.editfail : messages.addfail),
            {
              appearance: 'error',
              autoDismiss: true,
            }
          );
        }
      }}
    >
      {({ values, isValid, isSubmitting, errors, touched, setFieldValue }) => {
        const activeOption = options.find(
          (option) => option.type === Number(values.sliderType)
        );

        let dataInput: React.ReactNode;

        switch (activeOption?.type) {
          case DiscoverSliderType.TMDB_MOVIE_KEYWORD:
          case DiscoverSliderType.TMDB_TV_KEYWORD:
            dataInput = (
              <AsyncSelect
                key={`keyword-select-${defaultDataValue}`}
                inputId="data"
                isMulti
                className="react-select-container"
                classNamePrefix="react-select"
                noOptionsMessage={({ inputValue }) =>
                  inputValue === ''
                    ? intl.formatMessage(messages.starttyping)
                    : intl.formatMessage(messages.nooptions)
                }
                defaultValue={defaultDataValue}
                loadOptions={loadKeywordOptions}
                placeholder={intl.formatMessage(messages.searchKeywords)}
                onChange={(value) => {
                  const keywords = value.map((item) => item.value).join(',');

                  setFieldValue('data', keywords);
                }}
              />
            );
            break;
          case DiscoverSliderType.TMDB_MOVIE_GENRE:
            dataInput = (
              <AsyncSelect
                key={`movie-genre-select-${defaultDataValue}`}
                className="react-select-container"
                classNamePrefix="react-select"
                defaultValue={defaultDataValue?.[0]}
                defaultOptions
                cacheOptions
                loadOptions={loadMovieGenreOptions}
                placeholder={intl.formatMessage(messages.searchGenres)}
                onChange={(value) => {
                  setFieldValue('data', value?.value.toString());
                }}
              />
            );
            break;
          case DiscoverSliderType.TMDB_TV_GENRE:
            dataInput = (
              <AsyncSelect
                key={`tv-genre-select-${defaultDataValue}}`}
                className="react-select-container"
                classNamePrefix="react-select"
                defaultValue={defaultDataValue?.[0]}
                defaultOptions
                cacheOptions
                loadOptions={loadTvGenreOptions}
                placeholder={intl.formatMessage(messages.searchGenres)}
                onChange={(value) => {
                  setFieldValue('data', value?.value.toString());
                }}
              />
            );
            break;
          case DiscoverSliderType.TMDB_STUDIO:
            dataInput = (
              <AsyncSelect
                key={`studio-select-${defaultDataValue}`}
                className="react-select-container"
                classNamePrefix="react-select"
                defaultValue={defaultDataValue?.[0]}
                defaultOptions
                cacheOptions
                loadOptions={loadCompanyOptions}
                placeholder={intl.formatMessage(messages.searchStudios)}
                onChange={(value) => {
                  setFieldValue('data', value?.value.toString());
                }}
              />
            );
            break;
          case DiscoverSliderType.TMDB_MOVIE_STREAMING_SERVICES:
            dataInput = (
              <WatchProviderSelector
                type={'movie'}
                region={slider?.data?.split(',')[0]}
                activeProviders={
                  slider?.data
                    ?.split(',')[1]
                    .split('|')
                    .map((v) => Number(v)) ?? []
                }
                onChange={(region, providers) => {
                  setFieldValue('data', `${region},${providers.join('|')}`);
                }}
              />
            );
            break;
          case DiscoverSliderType.TMDB_TV_STREAMING_SERVICES:
            dataInput = (
              <WatchProviderSelector
                type={'tv'}
                region={slider?.data?.split(',')[0]}
                activeProviders={
                  slider?.data
                    ?.split(',')[1]
                    .split('|')
                    .map((v) => Number(v)) ?? []
                }
                onChange={(region, providers) => {
                  setFieldValue('data', `${region},${providers.join('|')}`);
                }}
              />
            );
            break;
          case DiscoverSliderType.BOOK_LIST:
            dataInput = (
              <>
                <Field
                  as="select"
                  id="data"
                  name="data"
                  disabled={
                    bookListsLoading || !bookLists || bookLists.length === 0
                  }
                  onChange={(event: React.ChangeEvent<HTMLSelectElement>) => {
                    const selectedList = bookLists?.find(
                      (list) => list.slug === event.target.value
                    );
                    setFieldValue('data', event.target.value);

                    if (
                      selectedList &&
                      (!values.title ||
                        bookLists?.some(
                          (list) => getBookListTitle(list) === values.title
                        ))
                    ) {
                      setFieldValue('title', getBookListTitle(selectedList));
                    }
                  }}
                >
                  <option value="">
                    {intl.formatMessage(messages.selectbooklist)}
                  </option>
                  {bookLists?.map((list) => (
                    <option key={list.slug} value={list.slug}>
                      {getBookListTitle(list)}
                    </option>
                  ))}
                </Field>
                {bookListsError && (
                  <div className="error">
                    {intl.formatMessage(messages.booklistsloadfailed)}
                  </div>
                )}
              </>
            );
            break;
          case DiscoverSliderType.MANGA_LIST:
          case DiscoverSliderType.COMIC_LIST: {
            const isManga =
              Number(values.sliderType) === DiscoverSliderType.MANGA_LIST;
            const serialLists = isManga ? mangaLists : comicLists;
            const serialListsError = isManga
              ? mangaListsError
              : comicListsError;
            dataInput = (
              <>
                <Field
                  as="select"
                  id="data"
                  name="data"
                  disabled={!serialLists || serialLists.length === 0}
                  onChange={(event: React.ChangeEvent<HTMLSelectElement>) => {
                    const selectedList = serialLists?.find(
                      (list) => list.slug === event.target.value
                    );
                    setFieldValue('data', event.target.value);
                    if (
                      selectedList &&
                      (!values.title ||
                        serialLists?.some((list) => list.name === values.title))
                    ) {
                      setFieldValue('title', selectedList.name);
                    }
                  }}
                >
                  <option value="">
                    {intl.formatMessage(messages.selectseriallist)}
                  </option>
                  {serialLists?.map((list) => (
                    <option key={list.slug} value={list.slug}>
                      {list.name}
                    </option>
                  ))}
                </Field>
                {serialListsError && (
                  <div className="error">
                    {intl.formatMessage(messages.seriallistsloadfailed)}
                  </div>
                )}
              </>
            );
            break;
          }
          case DiscoverSliderType.MANGA_TAG:
            dataInput = (
              <SerialTagSelector
                inputId="data"
                isMulti
                value={values.data}
                onChange={(value) => setFieldValue('data', value ?? '')}
              />
            );
            break;
          case DiscoverSliderType.MANGA_PUBLISHER:
          case DiscoverSliderType.COMIC_PUBLISHER:
            dataInput = (
              <SerialPublisherSelector
                key={`publisher-select-${activeOption.type}`}
                media={
                  activeOption.type === DiscoverSliderType.MANGA_PUBLISHER
                    ? 'manga'
                    : 'comics'
                }
                inputId="data"
                value={values.data}
                onChange={(value) => setFieldValue('data', value ?? '')}
              />
            );
            break;
          case DiscoverSliderType.COMIC_GENRE:
            dataInput = (
              <ComicGenreSelector
                inputId="data"
                value={values.data}
                onChange={(value) => setFieldValue('data', value ?? '')}
              />
            );
            break;
          default:
            dataInput = (
              <Field
                type="text"
                name="data"
                id="data"
                placeholder={activeOption?.dataPlaceholderText}
              />
            );
        }

        return (
          <Form data-testid="create-discover-option-form">
            <div className="flex flex-col space-y-2 text-gray-100">
              <Field
                as="select"
                id="sliderType"
                name="sliderType"
                onChange={(event: React.ChangeEvent<HTMLSelectElement>) => {
                  const sliderType = Number(event.target.value);
                  setFieldValue('sliderType', sliderType);

                  if (
                    sliderType === DiscoverSliderType.BOOK_LIST ||
                    sliderType === DiscoverSliderType.MANGA_LIST ||
                    sliderType === DiscoverSliderType.COMIC_LIST ||
                    sliderType === DiscoverSliderType.MANGA_TAG ||
                    sliderType === DiscoverSliderType.MANGA_PUBLISHER ||
                    sliderType === DiscoverSliderType.COMIC_PUBLISHER ||
                    sliderType === DiscoverSliderType.COMIC_GENRE
                  ) {
                    setFieldValue('data', '');
                    setFieldValue('title', '');
                  }
                }}
              >
                {options.map((option) => (
                  <option value={option.type} key={`type-${option.type}`}>
                    {option.title}
                  </option>
                ))}
              </Field>
              <Field
                type="text"
                name="title"
                id="title"
                placeholder={activeOption?.titlePlaceholderText}
              />
              {errors.title &&
                touched.title &&
                typeof errors.title === 'string' && (
                  <div className="error">{errors.title}</div>
                )}
              {dataInput}
              {errors.data &&
                touched.data &&
                typeof errors.data === 'string' && (
                  <div className="error">{errors.data}</div>
                )}
              <div className="flex-1" />
              {resultCount === 0 ? (
                <Tooltip content={intl.formatMessage(messages.needresults)}>
                  <div>
                    <Button buttonType="primary" buttonSize="sm" disabled>
                      {intl.formatMessage(messages.addSlider)}
                    </Button>
                  </div>
                </Tooltip>
              ) : (
                <div>
                  <Button
                    buttonType="primary"
                    buttonSize="sm"
                    disabled={isSubmitting || !isValid}
                  >
                    {intl.formatMessage(
                      slider ? messages.editSlider : messages.addSlider
                    )}
                  </Button>
                </div>
              )}
            </div>

            {activeOption && values.title && values.data && (
              <div className="relative py-4">
                {activeOption.type === DiscoverSliderType.BOOK_LIST ? (
                  <BookListSlider
                    sliderKey={`preview-${values.title}`}
                    title={values.title}
                    slug={values.data}
                    onNewTitles={updateResultCount}
                  />
                ) : activeOption.type === DiscoverSliderType.MANGA_LIST ||
                  activeOption.type === DiscoverSliderType.COMIC_LIST ? (
                  <SerialListSlider
                    media={
                      activeOption.type === DiscoverSliderType.MANGA_LIST
                        ? 'manga'
                        : 'comics'
                    }
                    sliderKey={`preview-${values.title}`}
                    title={values.title}
                    slug={values.data}
                    onNewTitles={updateResultCount}
                  />
                ) : activeOption.type === DiscoverSliderType.MANGA_TAG ||
                  activeOption.type === DiscoverSliderType.MANGA_PUBLISHER ||
                  activeOption.type === DiscoverSliderType.COMIC_PUBLISHER ||
                  activeOption.type === DiscoverSliderType.COMIC_GENRE ? (
                  (() => {
                    const { media, params } = serialSliderQuery(
                      activeOption.type === DiscoverSliderType.MANGA_TAG
                        ? 'mangaTag'
                        : activeOption.type ===
                            DiscoverSliderType.MANGA_PUBLISHER
                          ? 'mangaPublisher'
                          : activeOption.type ===
                              DiscoverSliderType.COMIC_PUBLISHER
                            ? 'comicPublisher'
                            : 'comicGenre',
                      values.data
                    );
                    return (
                      <SerialSlider
                        sliderKey={`preview-${values.title}`}
                        title={values.title}
                        url={`/api/v1/${media}/discover?page=1&${queryString(params)}`}
                        linkUrl={`/discover/${media}?${queryString(params)}`}
                        onNewTitles={updateResultCount}
                      />
                    );
                  })()
                ) : (
                  <MediaSlider
                    sliderKey={`preview-${values.title}`}
                    title={values.title}
                    url={activeOption.dataUrl.replace(
                      '$value',
                      encodeURIExtraParams(values.data)
                    )}
                    extraParams={
                      activeOption.type ===
                        DiscoverSliderType.TMDB_MOVIE_STREAMING_SERVICES ||
                      activeOption.type ===
                        DiscoverSliderType.TMDB_TV_STREAMING_SERVICES
                        ? activeOption.params
                            ?.replace(
                              '$regionValue',
                              encodeURIExtraParams(values?.data.split(',')[0])
                            )
                            .replace(
                              '$providersValue',
                              encodeURIExtraParams(values?.data.split(',')[1])
                            )
                        : activeOption.params?.replace(
                            '$value',
                            encodeURIExtraParams(values.data)
                          )
                    }
                    onNewTitles={updateResultCount}
                  />
                )}
              </div>
            )}
          </Form>
        );
      }}
    </Formik>
  );
};

export default CreateSlider;
