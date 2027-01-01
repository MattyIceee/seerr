import Alert from '@app/components/Common/Alert';
import Button from '@app/components/Common/Button';
import LoadingSpinner from '@app/components/Common/LoadingSpinner';
import PageTitle from '@app/components/Common/PageTitle';
import SensitiveInput from '@app/components/Common/SensitiveInput';
import SerialsSettings from '@app/components/Serials/SerialsSettings';
import LibraryItem from '@app/components/Settings/LibraryItem';
import useToasts from '@app/hooks/useToasts';
import globalMessages from '@app/i18n/globalMessages';
import defineMessages from '@app/utils/defineMessages';
import { isValidURL } from '@app/utils/urlValidationHelper';
import { ArrowDownOnSquareIcon } from '@heroicons/react/24/outline';
import type { BooksSettings, Library } from '@server/lib/settings';
import axios from 'axios';
import { Field, Form, Formik } from 'formik';
import { useMemo, useState, type ChangeEvent } from 'react';
import { useIntl } from 'react-intl';
import useSWR, { mutate } from 'swr';
import * as yup from 'yup';

import BookQuotaSelector from './BookQuotaSelector';
import NabusSettingsSection from './Nabus';
import { saveBooksSettings } from './booksSettingsClient';

type BooksSettingsResponse = BooksSettings & { forceDisabled: boolean };
type BooksSettingsFormValues = BooksSettings & { bulkGrant: boolean };
type ScriptoriumTestResult =
  | { ok: true; client?: { client?: string } }
  | { ok: false; error?: string };
type KavitaTestResult =
  | {
      ok: true;
      expiresAt: string | null;
      libraries: { id: number; name: string }[];
    }
  | { ok: false; error?: string };

const messages = defineMessages('components.Books.Settings', {
  booksSettings: 'Books & Comics',
  booksSettingsDescription:
    'Configure books, audiobooks, manga and comics: metadata, request permissions, and availability services.',
  books: 'Books',
  booksDescription:
    'Enable book requests. Books can only be enabled after the scriptorium connection test succeeds.',
  forceDisabledTitle: 'Books are force-disabled',
  forceDisabledDescription:
    'BOOKS_FORCE_DISABLED is set, so books remain disabled even when the switch is on.',
  scriptorium: 'scriptorium',
  scriptoriumDescription:
    'Configure the metadata service used for books, authors, series, and editions.',
  url: 'URL',
  apiKey: 'API key',
  testSuccess: 'Connection test succeeded.',
  testSuccessNamed: '{clientName} authenticated successfully.',
  testFailure: 'Connection test failed',
  validationUrl: 'Enter a valid HTTP or HTTPS URL.',
  connectionRequired:
    'A scriptorium URL and API key are required to enable books.',
  bulkGrant: 'Bulk grant',
  bulkGrantDescription:
    'Give audiobook and ebook request permission to users who can already request movies or TV.',
  nabus: 'nabus',
  nabusDescription:
    'Configure nabus servers and per-format profiles and root folders for book fulfilment.',
  kavita: 'Kavita',
  kavitaDescription:
    'Configure the Kavita server that serves your ebook libraries. Seerr scans the selected Book libraries for ebooks.',
  kavitaTestSuccess: 'Connection test succeeded.',
  kavitaKeyExpires: 'The API key expires on {date}.',
  kavitaKeyNeverExpires: 'The API key does not expire.',
  kavitaLibraries: 'Kavita book libraries',
  kavitaLibrariesDescription:
    'Select the Kavita libraries of type Book. Seerr scans these for ebooks.',
  kavitaLibrariesUntested:
    'Test the connection to load the Kavita book libraries.',
  kavitaLibrariesEmpty: 'No Kavita book libraries were found on this server.',
  plexAudiobookLibraries: 'Plex audiobook libraries',
  plexAudiobookLibrariesDescription:
    'Select the Plex music libraries that contain audiobooks. Seerr will scan these libraries for album folders containing [hc-<editionId>].',
  plexAudiobookLibrariesEmpty:
    'No Plex music libraries were found. Sync Plex libraries in Plex settings first.',
  plexAudiobookLibrariesLoadFailed: 'Unable to load Plex libraries.',
  jellyfinAudiobookLibraries: 'Jellyfin audiobook libraries',
  jellyfinAudiobookLibrariesDescription:
    'Select the Jellyfin music libraries that contain audiobooks. Seerr will scan these libraries for album folders containing [hc-<editionId>].',
  jellyfinAudiobookLibrariesEmpty:
    'No Jellyfin music libraries were found. Sync Jellyfin libraries in Jellyfin settings first.',
  jellyfinAudiobookLibrariesLoadFailed: 'Unable to load Jellyfin libraries.',
  defaultBookQuota: 'Default quota',
  defaultBookQuotaDescription:
    'Set the default request limit and time period for new users. Book, audiobook, manga and comic requests all count toward it.',
  loadFailed: 'Unable to load books settings.',
  settingsSaved: 'Books settings saved successfully.',
  settingsSaveFailed: 'Unable to save books settings.',
  bulkGrantFailed:
    'Books settings were saved, but the bulk permission grant failed.',
  bulkGrantUpdated:
    'Books settings saved. {count, plural, one {# user was updated.} other {# users were updated.}}',
});

const responseError = (error: unknown): string | undefined => {
  if (axios.isAxiosError<{ error?: string; message?: string }>(error)) {
    const data = error.response?.data;
    return typeof data?.error === 'string'
      ? data.error
      : typeof data?.message === 'string'
        ? data.message
        : undefined;
  }

  return undefined;
};

const SettingsBooks = () => {
  const intl = useIntl();
  const { addToast } = useToasts();
  const [isTesting, setIsTesting] = useState(false);
  const [testResult, setTestResult] = useState<ScriptoriumTestResult>();
  const [isTestingKavita, setIsTestingKavita] = useState(false);
  const [kavitaTestResult, setKavitaTestResult] = useState<KavitaTestResult>();
  const {
    data,
    error,
    mutate: revalidate,
  } = useSWR<BooksSettingsResponse>('/api/v1/settings/books');
  const { data: plexLibraries, error: plexLibrariesError } = useSWR<Library[]>(
    data?.enabled ? '/api/v1/settings/plex/library' : null
  );
  const { data: jellyfinLibraries, error: jellyfinLibrariesError } = useSWR<
    Library[]
  >(data?.enabled ? '/api/v1/settings/jellyfin/library' : null);
  const plexMusicLibraries = useMemo(
    () => plexLibraries?.filter((library) => library.type === 'artist') ?? [],
    [plexLibraries]
  );
  const jellyfinMusicLibraries = useMemo(
    () =>
      jellyfinLibraries?.filter((library) => library.type === 'artist') ?? [],
    [jellyfinLibraries]
  );

  const testConnection = async (scriptorium: BooksSettings['scriptorium']) => {
    setIsTesting(true);
    setTestResult(undefined);

    try {
      const response = await axios.post<ScriptoriumTestResult>(
        '/api/v1/settings/books/test-scriptorium',
        { scriptorium }
      );
      setTestResult(response.data);
    } catch (requestError) {
      setTestResult({ ok: false, error: responseError(requestError) });
    } finally {
      setIsTesting(false);
    }
  };

  const testKavitaConnection = async (kavita: BooksSettings['kavita']) => {
    setIsTestingKavita(true);
    setKavitaTestResult(undefined);

    try {
      const response = await axios.post<KavitaTestResult>(
        '/api/v1/settings/books/test-kavita',
        { kavita: { url: kavita.url, apiKey: kavita.apiKey } }
      );
      setKavitaTestResult(response.data);
    } catch (requestError) {
      setKavitaTestResult({ ok: false, error: responseError(requestError) });
    } finally {
      setIsTestingKavita(false);
    }
  };

  if (!data && !error) {
    return <LoadingSpinner />;
  }

  if (!data) {
    return (
      <Alert type="error" title={intl.formatMessage(messages.loadFailed)} />
    );
  }

  const schema = yup
    .object({
      enabled: yup.boolean().required(),
      scriptorium: yup.object({
        url: yup
          .string()
          .test(
            'valid-url',
            intl.formatMessage(messages.validationUrl),
            (value) => !value || isValidURL(value)
          ),
        apiKey: yup.string(),
      }),
      kavita: yup.object({
        url: yup
          .string()
          .test(
            'valid-url',
            intl.formatMessage(messages.validationUrl),
            (value) => !value || isValidURL(value)
          ),
      }),
      bulkGrant: yup.boolean().required(),
    })
    .test(
      'scriptorium-required',
      intl.formatMessage(messages.connectionRequired),
      (values) => {
        if (!values.enabled) {
          return true;
        }

        return Boolean(
          values.scriptorium?.url?.trim() && values.scriptorium?.apiKey?.trim()
        );
      }
    );

  return (
    <>
      <PageTitle
        title={[
          intl.formatMessage(messages.booksSettings),
          intl.formatMessage(globalMessages.settings),
        ]}
      />
      <div className="mb-6">
        <h3 className="heading">
          {intl.formatMessage(messages.booksSettings)}
        </h3>
        <p className="description">
          {intl.formatMessage(messages.booksSettingsDescription)}
        </p>
      </div>
      {data.forceDisabled && (
        <Alert
          type="warning"
          title={intl.formatMessage(messages.forceDisabledTitle)}
        >
          {intl.formatMessage(messages.forceDisabledDescription)}
        </Alert>
      )}
      <Formik<BooksSettingsFormValues>
        initialValues={{
          enabled: data.enabled,
          scriptorium: data.scriptorium,
          nabus: data.nabus,
          kavita: data.kavita,
          plexAudiobookLibraryIds: data.plexAudiobookLibraryIds,
          jellyfinAudiobookLibraryIds: data.jellyfinAudiobookLibraryIds,
          defaultQuota: data.defaultQuota,
          defaultPermissionsExt: data.defaultPermissionsExt,
          bulkGrantDone: data.bulkGrantDone,
          bulkGrant: !data.bulkGrantDone,
        }}
        validationSchema={schema}
        validateOnMount
        enableReinitialize
        onSubmit={async (values) => {
          const { bulkGrant, ...submitted } = values;

          try {
            const result = await saveBooksSettings(data, submitted, bulkGrant);

            if (!result.ok) {
              addToast(
                result.settingsSaved
                  ? intl.formatMessage(messages.bulkGrantFailed)
                  : (responseError(result.error) ??
                      intl.formatMessage(messages.settingsSaveFailed)),
                {
                  autoDismiss: true,
                  appearance: 'error',
                }
              );
              return;
            }

            setTestResult(undefined);
            addToast(
              result.bulkGrant
                ? intl.formatMessage(messages.bulkGrantUpdated, {
                    count: result.bulkGrant.granted,
                  })
                : intl.formatMessage(messages.settingsSaved),
              {
                autoDismiss: true,
                appearance: 'success',
              }
            );
          } finally {
            await revalidate();
            mutate('/api/v1/settings/public');
          }
        }}
      >
        {({
          errors,
          touched,
          values,
          setFieldValue,
          isSubmitting,
          isValid,
        }) => (
          <Form className="section">
            <div className="form-group">
              <h3 className="heading">{intl.formatMessage(messages.books)}</h3>
              <p className="description">
                {intl.formatMessage(messages.booksDescription)}
              </p>
              <div className="form-row">
                <label htmlFor="enabled" className="checkbox-label">
                  {intl.formatMessage(messages.books)}
                </label>
                <div className="form-input-area">
                  <Field
                    type="checkbox"
                    id="enabled"
                    name="enabled"
                    onChange={() => setFieldValue('enabled', !values.enabled)}
                  />
                  {typeof errors.enabled === 'string' && errors.enabled && (
                    <div className="error">{errors.enabled}</div>
                  )}
                </div>
              </div>
            </div>

            <div className="form-group">
              <h3 className="heading">
                {intl.formatMessage(messages.scriptorium)}
              </h3>
              <p className="description">
                {intl.formatMessage(messages.scriptoriumDescription)}
              </p>
              <div className="form-row">
                <label htmlFor="scriptoriumUrl" className="text-label">
                  {intl.formatMessage(messages.url)}
                </label>
                <div className="form-input-area">
                  <Field
                    type="text"
                    inputMode="url"
                    id="scriptoriumUrl"
                    name="scriptorium.url"
                    autoComplete="off"
                    onChange={(event: ChangeEvent<HTMLInputElement>) => {
                      setTestResult(undefined);
                      setFieldValue('scriptorium.url', event.target.value);
                    }}
                  />
                  {typeof errors.scriptorium?.url === 'string' &&
                    errors.scriptorium.url &&
                    touched.scriptorium?.url && (
                      <div className="error">{errors.scriptorium.url}</div>
                    )}
                </div>
              </div>
              <div className="form-row">
                <label htmlFor="scriptoriumApiKey" className="text-label">
                  {intl.formatMessage(messages.apiKey)}
                </label>
                <div className="form-input-area">
                  <div className="flex items-center gap-2">
                    <div className="form-input-field flex-1">
                      <SensitiveInput
                        as="field"
                        type="password"
                        id="scriptoriumApiKey"
                        name="scriptorium.apiKey"
                        onChange={(event: ChangeEvent<HTMLInputElement>) => {
                          setTestResult(undefined);
                          setFieldValue(
                            'scriptorium.apiKey',
                            event.target.value
                          );
                        }}
                      />
                    </div>
                    <Button
                      type="button"
                      onClick={() => testConnection(values.scriptorium)}
                      disabled={isTesting || isSubmitting}
                    >
                      {isTesting
                        ? intl.formatMessage(globalMessages.testing)
                        : intl.formatMessage(globalMessages.test)}
                    </Button>
                  </div>
                </div>
              </div>
              {testResult && (
                <div className="form-row">
                  <div className="form-input-area">
                    {testResult.ok ? (
                      <Alert
                        type="info"
                        title={
                          testResult.client?.client
                            ? intl.formatMessage(messages.testSuccessNamed, {
                                clientName: testResult.client.client,
                              })
                            : intl.formatMessage(messages.testSuccess)
                        }
                      />
                    ) : (
                      <Alert
                        type="error"
                        title={intl.formatMessage(messages.testFailure)}
                      >
                        {testResult.error}
                      </Alert>
                    )}
                  </div>
                </div>
              )}
            </div>

            {values.enabled && !data.forceDisabled && (
              <>
                {!data.bulkGrantDone && (
                  <div className="form-group">
                    <h3 className="heading">
                      {intl.formatMessage(messages.bulkGrant)}
                    </h3>
                    <p className="description">
                      {intl.formatMessage(messages.bulkGrantDescription)}
                    </p>
                    <div className="form-row">
                      <label htmlFor="bulkGrant" className="checkbox-label">
                        {intl.formatMessage(messages.bulkGrant)}
                      </label>
                      <div className="form-input-area">
                        <Field
                          type="checkbox"
                          id="bulkGrant"
                          name="bulkGrant"
                          onChange={() =>
                            setFieldValue('bulkGrant', !values.bulkGrant)
                          }
                        />
                      </div>
                    </div>
                  </div>
                )}

                <div className="form-group">
                  <h3 className="heading">
                    {intl.formatMessage(messages.nabus)}
                  </h3>
                  <p className="description">
                    {intl.formatMessage(messages.nabusDescription)}
                  </p>
                  <NabusSettingsSection
                    servers={values.nabus}
                    onChange={(nabus) => setFieldValue('nabus', nabus)}
                    disabled={isSubmitting}
                  />
                </div>

                <div className="form-group">
                  <h3 className="heading">
                    {intl.formatMessage(messages.kavita)}
                  </h3>
                  <p className="description">
                    {intl.formatMessage(messages.kavitaDescription)}
                  </p>
                  <div className="form-row">
                    <label htmlFor="kavitaUrl" className="text-label">
                      {intl.formatMessage(messages.url)}
                    </label>
                    <div className="form-input-area">
                      <Field
                        type="text"
                        inputMode="url"
                        id="kavitaUrl"
                        name="kavita.url"
                        autoComplete="off"
                        onChange={(event: ChangeEvent<HTMLInputElement>) => {
                          setKavitaTestResult(undefined);
                          setFieldValue('kavita.url', event.target.value);
                        }}
                      />
                    </div>
                  </div>
                  <div className="form-row">
                    <label htmlFor="kavitaApiKey" className="text-label">
                      {intl.formatMessage(messages.apiKey)}
                    </label>
                    <div className="form-input-area">
                      <div className="flex items-center gap-2">
                        <div className="form-input-field flex-1">
                          <SensitiveInput
                            as="field"
                            type="password"
                            id="kavitaApiKey"
                            name="kavita.apiKey"
                            onChange={(
                              event: ChangeEvent<HTMLInputElement>
                            ) => {
                              setKavitaTestResult(undefined);
                              setFieldValue(
                                'kavita.apiKey',
                                event.target.value
                              );
                            }}
                          />
                        </div>
                        <Button
                          type="button"
                          onClick={() => testKavitaConnection(values.kavita)}
                          disabled={isTestingKavita || isSubmitting}
                        >
                          {isTestingKavita
                            ? intl.formatMessage(globalMessages.testing)
                            : intl.formatMessage(globalMessages.test)}
                        </Button>
                      </div>
                    </div>
                  </div>
                  {kavitaTestResult && (
                    <div className="form-row">
                      <div className="form-input-area">
                        {kavitaTestResult.ok ? (
                          <Alert
                            type="info"
                            title={intl.formatMessage(
                              messages.kavitaTestSuccess
                            )}
                          >
                            {kavitaTestResult.expiresAt
                              ? intl.formatMessage(messages.kavitaKeyExpires, {
                                  date: intl.formatDate(
                                    kavitaTestResult.expiresAt,
                                    {
                                      year: 'numeric',
                                      month: 'long',
                                      day: 'numeric',
                                    }
                                  ),
                                })
                              : intl.formatMessage(
                                  messages.kavitaKeyNeverExpires
                                )}
                          </Alert>
                        ) : (
                          <Alert
                            type="error"
                            title={intl.formatMessage(messages.testFailure)}
                          >
                            {kavitaTestResult.error}
                          </Alert>
                        )}
                      </div>
                    </div>
                  )}
                  <div className="form-row">
                    <span className="text-label">
                      {intl.formatMessage(messages.kavitaLibraries)}
                    </span>
                    <div className="form-input-area">
                      <p className="description">
                        {intl.formatMessage(
                          messages.kavitaLibrariesDescription
                        )}
                      </p>
                      {!kavitaTestResult ? (
                        <Alert
                          type="info"
                          title={intl.formatMessage(
                            messages.kavitaLibrariesUntested
                          )}
                        />
                      ) : kavitaTestResult.ok ? (
                        kavitaTestResult.libraries.length === 0 ? (
                          <Alert
                            type="info"
                            title={intl.formatMessage(
                              messages.kavitaLibrariesEmpty
                            )}
                          />
                        ) : (
                          <ul className="mt-4 grid grid-cols-1 gap-5 sm:grid-cols-2 sm:gap-6 lg:grid-cols-4">
                            {kavitaTestResult.libraries.map((library) => (
                              <LibraryItem
                                key={`kavita-library-${library.id}`}
                                name={library.name}
                                isEnabled={values.kavita.libraryIds.includes(
                                  library.id
                                )}
                                onToggle={() => {
                                  const selected = values.kavita.libraryIds;
                                  setFieldValue(
                                    'kavita.libraryIds',
                                    selected.includes(library.id)
                                      ? selected.filter(
                                          (id) => id !== library.id
                                        )
                                      : [...selected, library.id]
                                  );
                                }}
                              />
                            ))}
                          </ul>
                        )
                      ) : null}
                    </div>
                  </div>
                </div>

                <div className="form-group">
                  <h3 className="heading">
                    {intl.formatMessage(messages.plexAudiobookLibraries)}
                  </h3>
                  <p className="description">
                    {intl.formatMessage(
                      messages.plexAudiobookLibrariesDescription
                    )}
                  </p>
                  {plexLibrariesError ? (
                    <Alert
                      type="error"
                      title={intl.formatMessage(
                        messages.plexAudiobookLibrariesLoadFailed
                      )}
                    />
                  ) : !plexLibraries ? (
                    <LoadingSpinner />
                  ) : plexMusicLibraries.length === 0 ? (
                    <Alert
                      type="info"
                      title={intl.formatMessage(
                        messages.plexAudiobookLibrariesEmpty
                      )}
                    />
                  ) : (
                    <ul className="mt-4 grid grid-cols-1 gap-5 sm:grid-cols-2 sm:gap-6 lg:grid-cols-4">
                      {plexMusicLibraries.map((library) => (
                        <LibraryItem
                          key={`plex-audiobook-library-${library.id}`}
                          name={library.name}
                          isEnabled={values.plexAudiobookLibraryIds.includes(
                            library.id
                          )}
                          onToggle={() => {
                            const selected = values.plexAudiobookLibraryIds;
                            setFieldValue(
                              'plexAudiobookLibraryIds',
                              selected.includes(library.id)
                                ? selected.filter((id) => id !== library.id)
                                : [...selected, library.id]
                            );
                          }}
                        />
                      ))}
                    </ul>
                  )}
                </div>

                <div className="form-group">
                  <h3 className="heading">
                    {intl.formatMessage(messages.jellyfinAudiobookLibraries)}
                  </h3>
                  <p className="description">
                    {intl.formatMessage(
                      messages.jellyfinAudiobookLibrariesDescription
                    )}
                  </p>
                  {jellyfinLibrariesError ? (
                    <Alert
                      type="error"
                      title={intl.formatMessage(
                        messages.jellyfinAudiobookLibrariesLoadFailed
                      )}
                    />
                  ) : !jellyfinLibraries ? (
                    <LoadingSpinner />
                  ) : jellyfinMusicLibraries.length === 0 ? (
                    <Alert
                      type="info"
                      title={intl.formatMessage(
                        messages.jellyfinAudiobookLibrariesEmpty
                      )}
                    />
                  ) : (
                    <ul className="mt-4 grid grid-cols-1 gap-5 sm:grid-cols-2 sm:gap-6 lg:grid-cols-4">
                      {jellyfinMusicLibraries.map((library) => (
                        <LibraryItem
                          key={`jellyfin-audiobook-library-${library.id}`}
                          name={library.name}
                          isEnabled={values.jellyfinAudiobookLibraryIds.includes(
                            library.id
                          )}
                          onToggle={() => {
                            const selected = values.jellyfinAudiobookLibraryIds;
                            setFieldValue(
                              'jellyfinAudiobookLibraryIds',
                              selected.includes(library.id)
                                ? selected.filter((id) => id !== library.id)
                                : [...selected, library.id]
                            );
                          }}
                        />
                      ))}
                    </ul>
                  )}
                </div>

                <div className="form-group">
                  <h3 className="heading">
                    {intl.formatMessage(messages.defaultBookQuota)}
                  </h3>
                  <p className="description">
                    {intl.formatMessage(messages.defaultBookQuotaDescription)}
                  </p>
                  <div className="form-row">
                    <span className="text-label">
                      {intl.formatMessage(messages.defaultBookQuota)}
                    </span>
                    <div className="form-input-area">
                      <BookQuotaSelector
                        onChange={setFieldValue}
                        dayFieldName="defaultQuota.quotaDays"
                        limitFieldName="defaultQuota.quotaLimit"
                        defaultDays={values.defaultQuota.quotaDays ?? 7}
                        defaultLimit={values.defaultQuota.quotaLimit ?? 0}
                        isDisabled={isSubmitting}
                      />
                    </div>
                  </div>
                </div>
              </>
            )}

            <div className="actions">
              <div className="flex justify-end">
                <span className="ml-3 inline-flex rounded-md shadow-sm">
                  <Button
                    buttonType="primary"
                    type="submit"
                    disabled={isSubmitting || !isValid || isTesting}
                  >
                    <ArrowDownOnSquareIcon />
                    <span>
                      {isSubmitting
                        ? intl.formatMessage(globalMessages.saving)
                        : intl.formatMessage(globalMessages.save)}
                    </span>
                  </Button>
                </span>
              </div>
            </div>
          </Form>
        )}
      </Formik>
      <SerialsSettings />
    </>
  );
};

export default SettingsBooks;
