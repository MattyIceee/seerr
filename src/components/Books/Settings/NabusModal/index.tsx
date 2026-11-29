import Alert from '@app/components/Common/Alert';
import Modal from '@app/components/Common/Modal';
import SensitiveInput from '@app/components/Common/SensitiveInput';
import useToasts from '@app/hooks/useToasts';
import globalMessages from '@app/i18n/globalMessages';
import defineMessages from '@app/utils/defineMessages';
import type { NabusProfile, NabusRootFolder } from '@server/books/api/nabus';
import type { NabusSettings } from '@server/lib/settings';
import axios from 'axios';
import { Field, Formik } from 'formik';
import { useCallback, useEffect, useState } from 'react';
import { useIntl } from 'react-intl';
import * as Yup from 'yup';

interface NabusTestResponse {
  version: string;
  healthy: boolean;
  profiles: NabusProfile[];
  rootFolders: NabusRootFolder[];
}

interface NabusFormValues {
  name: string;
  hostname: string;
  port: number | string;
  ssl: boolean;
  apiKey: string;
  baseUrl: string;
  isDefault: boolean;
  syncEnabled: boolean;
  audiobookProfileId: number | string;
  audiobookRootFolder: string;
  ebookProfileId: number | string;
  ebookRootFolder: string;
}

interface NabusModalProps {
  nabus: NabusSettings | null;
  onClose: () => void;
  onSave: (nabus: NabusSettings) => void;
}

const messages = defineMessages('components.Books.Settings.NabusModal', {
  addServer: 'Add New nabus Server',
  editServer: 'Edit nabus Server',
  validationNameRequired: 'You must provide a server name',
  validationHostnameRequired: 'You must provide a valid hostname or IP address',
  validationPortRequired: 'You must provide a valid port number',
  validationApiKeyRequired: 'You must provide an API key',
  validationProfileRequired: 'You must select a profile',
  validationRootFolderRequired: 'You must select a root folder',
  validationBaseUrlLeadingSlash: 'URL base must have a leading slash',
  validationBaseUrlTrailingSlash: 'URL base must not end in a trailing slash',
  testSuccess: 'nabus connection established successfully.',
  testUnhealthy: 'nabus is reachable, but its health check is failing.',
  testFailure: 'Failed to connect to nabus.',
  saveFailure: 'Unable to save nabus settings.',
  defaultServer: 'Default Server',
  serverName: 'Server Name',
  hostname: 'Hostname or IP Address',
  port: 'Port',
  ssl: 'Use SSL',
  apiKey: 'API Key',
  apiKeyHelp: 'Enter the API key configured in nabus.',
  baseUrl: 'URL Base',
  baseUrlHelp:
    'If nabus is hosted under a URL base, enter it here (for example, /nabus). Leave blank otherwise.',
  syncEnabled: 'Enable Scan',
  syncEnabledHelp: 'Include this server in nabus queue synchronization.',
  audiobook: 'Audiobook',
  ebook: 'Ebook',
  profile: 'Profile',
  rootFolder: 'Root Folder',
  selectProfile: 'Select profile',
  selectRootFolder: 'Select root folder',
  loadingProfiles: 'Loading profiles…',
  loadingRootFolders: 'Loading root folders…',
  testFirstProfiles: 'Test connection to load profiles',
  testFirstRootFolders: 'Test connection to load root folders',
});

const formats = [
  {
    format: 'audiobook',
    profileField: 'audiobookProfileId',
    rootFolderField: 'audiobookRootFolder',
    label: messages.audiobook,
  },
  {
    format: 'ebook',
    profileField: 'ebookProfileId',
    rootFolderField: 'ebookRootFolder',
    label: messages.ebook,
  },
] as const;

const NabusModal = ({ onClose, nabus, onSave }: NabusModalProps) => {
  const intl = useIntl();
  const { addToast } = useToasts();
  const [isValidated, setIsValidated] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [testFailed, setTestFailed] = useState(false);
  const [testResponse, setTestResponse] = useState<NabusTestResponse>();

  const schema = Yup.object().shape({
    name: Yup.string().required(
      intl.formatMessage(messages.validationNameRequired)
    ),
    hostname: Yup.string().required(
      intl.formatMessage(messages.validationHostnameRequired)
    ),
    port: Yup.number()
      .typeError(intl.formatMessage(messages.validationPortRequired))
      .integer()
      .min(1)
      .max(65535)
      .required(intl.formatMessage(messages.validationPortRequired)),
    apiKey: Yup.string().required(
      intl.formatMessage(messages.validationApiKeyRequired)
    ),
    baseUrl: Yup.string()
      .test(
        'leading-slash',
        intl.formatMessage(messages.validationBaseUrlLeadingSlash),
        (value) => !value || value.startsWith('/')
      )
      .test(
        'no-trailing-slash',
        intl.formatMessage(messages.validationBaseUrlTrailingSlash),
        (value) => !value || !value.endsWith('/')
      ),
    audiobookProfileId: Yup.number()
      .typeError(intl.formatMessage(messages.validationProfileRequired))
      .required(intl.formatMessage(messages.validationProfileRequired)),
    audiobookRootFolder: Yup.string().required(
      intl.formatMessage(messages.validationRootFolderRequired)
    ),
    ebookProfileId: Yup.number()
      .typeError(intl.formatMessage(messages.validationProfileRequired))
      .required(intl.formatMessage(messages.validationProfileRequired)),
    ebookRootFolder: Yup.string().required(
      intl.formatMessage(messages.validationRootFolderRequired)
    ),
  });

  const testConnection = useCallback(
    async (connection: {
      hostname: string;
      port: number | string;
      apiKey: string;
      baseUrl?: string;
      useSsl: boolean;
    }) => {
      setIsTesting(true);
      setTestFailed(false);

      try {
        const response = await axios.post<NabusTestResponse>(
          '/api/v1/settings/books/nabus/test',
          {
            id: nabus?.id,
            hostname: connection.hostname,
            port: Number(connection.port),
            apiKey: connection.apiKey,
            baseUrl: connection.baseUrl || undefined,
            useSsl: connection.useSsl,
          }
        );

        setTestResponse(response.data);
        setIsValidated(response.data.healthy);
        addToast(
          intl.formatMessage(
            response.data.healthy
              ? messages.testSuccess
              : messages.testUnhealthy
          ),
          {
            appearance: response.data.healthy ? 'success' : 'warning',
            autoDismiss: true,
          }
        );
      } catch {
        setTestResponse(undefined);
        setIsValidated(false);
        setTestFailed(true);
        addToast(intl.formatMessage(messages.testFailure), {
          appearance: 'error',
          autoDismiss: true,
        });
      } finally {
        setIsTesting(false);
      }
    },
    [addToast, intl, nabus?.id]
  );

  useEffect(() => {
    if (nabus) {
      testConnection({
        apiKey: nabus.apiKey,
        hostname: nabus.hostname,
        port: nabus.port,
        baseUrl: nabus.baseUrl,
        useSsl: nabus.useSsl,
      });
    }
  }, [nabus, testConnection]);

  const invalidateConnection = () => {
    setIsValidated(false);
    setTestFailed(false);
    setTestResponse(undefined);
  };

  return (
    <Formik<NabusFormValues>
      initialValues={{
        name: nabus?.name ?? '',
        hostname: nabus?.hostname ?? '',
        port: nabus?.port ?? 8080,
        ssl: nabus?.useSsl ?? false,
        apiKey: nabus?.apiKey ?? '',
        baseUrl: nabus?.baseUrl ?? '',
        isDefault: nabus?.isDefault ?? false,
        syncEnabled: nabus?.syncEnabled ?? true,
        audiobookProfileId: nabus?.audiobookProfileId ?? '',
        audiobookRootFolder: nabus?.audiobookRootFolder ?? '',
        ebookProfileId: nabus?.ebookProfileId ?? '',
        ebookRootFolder: nabus?.ebookRootFolder ?? '',
      }}
      validationSchema={schema}
      onSubmit={async (values) => {
        try {
          const submission: NabusSettings = {
            id: nabus?.id ?? 0,
            name: values.name,
            hostname: values.hostname,
            port: Number(values.port),
            useSsl: values.ssl,
            baseUrl: values.baseUrl || undefined,
            apiKey: values.apiKey,
            isDefault: values.isDefault,
            syncEnabled: values.syncEnabled,
            audiobookProfileId: Number(values.audiobookProfileId),
            audiobookRootFolder: values.audiobookRootFolder,
            ebookProfileId: Number(values.ebookProfileId),
            ebookRootFolder: values.ebookRootFolder,
          };
          const response = nabus
            ? await axios.put<NabusSettings>(
                `/api/v1/settings/books/nabus/${nabus.id}`,
                submission
              )
            : await axios.post<NabusSettings>(
                '/api/v1/settings/books/nabus',
                submission
              );

          onSave(response.data);
        } catch {
          addToast(intl.formatMessage(messages.saveFailure), {
            appearance: 'error',
            autoDismiss: true,
          });
        }
      }}
    >
      {({
        errors,
        touched,
        values,
        handleSubmit,
        setFieldValue,
        isSubmitting,
        isValid,
      }) => (
        <Modal
          onCancel={onClose}
          onOk={() => handleSubmit()}
          okButtonType="primary"
          okText={
            isSubmitting
              ? intl.formatMessage(globalMessages.saving)
              : nabus
                ? intl.formatMessage(globalMessages.save)
                : intl.formatMessage(messages.addServer)
          }
          secondaryButtonType="warning"
          secondaryText={
            isTesting
              ? intl.formatMessage(globalMessages.testing)
              : intl.formatMessage(globalMessages.test)
          }
          onSecondary={() =>
            testConnection({
              apiKey: values.apiKey,
              baseUrl: values.baseUrl,
              hostname: values.hostname,
              port: values.port,
              useSsl: values.ssl,
            })
          }
          secondaryDisabled={
            !values.apiKey ||
            !values.hostname ||
            !values.port ||
            isTesting ||
            isSubmitting
          }
          okDisabled={!isValidated || isSubmitting || isTesting || !isValid}
          title={intl.formatMessage(
            nabus ? messages.editServer : messages.addServer
          )}
        >
          <div className="mb-6">
            <div className="form-row">
              <label htmlFor="isDefault" className="checkbox-label">
                {intl.formatMessage(messages.defaultServer)}
              </label>
              <div className="form-input-area">
                <Field type="checkbox" id="isDefault" name="isDefault" />
              </div>
            </div>
            <div className="form-row">
              <label htmlFor="name" className="text-label">
                {intl.formatMessage(messages.serverName)}
                <span className="label-required">*</span>
              </label>
              <div className="form-input-area">
                <div className="form-input-field">
                  <Field
                    id="name"
                    name="name"
                    type="text"
                    autoComplete="off"
                    data-form-type="other"
                    data-1pignore="true"
                    data-lpignore="true"
                    data-bwignore="true"
                  />
                </div>
                {typeof errors.name === 'string' &&
                  errors.name &&
                  touched.name && <div className="error">{errors.name}</div>}
              </div>
            </div>
            <div className="form-row">
              <label htmlFor="hostname" className="text-label">
                {intl.formatMessage(messages.hostname)}
                <span className="label-required">*</span>
              </label>
              <div className="form-input-area">
                <div className="form-input-field">
                  <span className="protocol">
                    {values.ssl ? 'https://' : 'http://'}
                  </span>
                  <Field
                    id="hostname"
                    name="hostname"
                    type="text"
                    inputMode="url"
                    className="rounded-r-only"
                    onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
                      invalidateConnection();
                      setFieldValue('hostname', event.target.value);
                    }}
                  />
                </div>
                {typeof errors.hostname === 'string' &&
                  errors.hostname &&
                  touched.hostname && (
                    <div className="error">{errors.hostname}</div>
                  )}
              </div>
            </div>
            <div className="form-row">
              <label htmlFor="port" className="text-label">
                {intl.formatMessage(messages.port)}
                <span className="label-required">*</span>
              </label>
              <div className="form-input-area">
                <Field
                  id="port"
                  name="port"
                  type="text"
                  inputMode="numeric"
                  className="short"
                  onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
                    invalidateConnection();
                    setFieldValue('port', event.target.value);
                  }}
                />
                {typeof errors.port === 'string' &&
                  errors.port &&
                  touched.port && <div className="error">{errors.port}</div>}
              </div>
            </div>
            <div className="form-row">
              <label htmlFor="ssl" className="checkbox-label">
                {intl.formatMessage(messages.ssl)}
              </label>
              <div className="form-input-area">
                <Field
                  type="checkbox"
                  id="ssl"
                  name="ssl"
                  onChange={() => {
                    invalidateConnection();
                    setFieldValue('ssl', !values.ssl);
                  }}
                />
              </div>
            </div>
            <div className="form-row">
              <label htmlFor="apiKey" className="text-label">
                {intl.formatMessage(messages.apiKey)}
                <span className="label-required">*</span>
                <span className="label-tip">
                  {intl.formatMessage(messages.apiKeyHelp)}
                </span>
              </label>
              <div className="form-input-area">
                <div className="form-input-field">
                  <SensitiveInput
                    as="field"
                    id="apiKey"
                    name="apiKey"
                    onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
                      invalidateConnection();
                      setFieldValue('apiKey', event.target.value);
                    }}
                  />
                </div>
                {typeof errors.apiKey === 'string' &&
                  errors.apiKey &&
                  touched.apiKey && (
                    <div className="error">{errors.apiKey}</div>
                  )}
              </div>
            </div>
            <div className="form-row">
              <label htmlFor="baseUrl" className="text-label">
                {intl.formatMessage(messages.baseUrl)}
                <span className="label-tip">
                  {intl.formatMessage(messages.baseUrlHelp)}
                </span>
              </label>
              <div className="form-input-area">
                <div className="form-input-field">
                  <Field
                    id="baseUrl"
                    name="baseUrl"
                    type="text"
                    inputMode="url"
                    onChange={(event: React.ChangeEvent<HTMLInputElement>) => {
                      invalidateConnection();
                      setFieldValue('baseUrl', event.target.value);
                    }}
                  />
                </div>
                {typeof errors.baseUrl === 'string' &&
                  errors.baseUrl &&
                  touched.baseUrl && (
                    <div className="error">{errors.baseUrl}</div>
                  )}
              </div>
            </div>
            {testFailed && (
              <div className="form-row">
                <div className="form-input-area">
                  <Alert
                    type="error"
                    title={intl.formatMessage(messages.testFailure)}
                  />
                </div>
              </div>
            )}
            {testResponse && (
              <div className="form-row">
                <div className="form-input-area">
                  <Alert
                    type={testResponse.healthy ? 'info' : 'warning'}
                    title={intl.formatMessage(
                      testResponse.healthy
                        ? messages.testSuccess
                        : messages.testUnhealthy
                    )}
                  />
                </div>
              </div>
            )}
            {formats.map((format) => (
              <div key={format.format}>
                <div className="form-row">
                  <span className="text-label">
                    {intl.formatMessage(format.label)}
                  </span>
                </div>
                <div className="form-row">
                  <label htmlFor={format.profileField} className="text-label">
                    {intl.formatMessage(messages.profile)}
                    <span className="label-required">*</span>
                  </label>
                  <div className="form-input-area">
                    <div className="form-input-field">
                      <Field
                        as="select"
                        id={format.profileField}
                        name={format.profileField}
                        disabled={!isValidated || isTesting}
                      >
                        <option value="">
                          {isTesting
                            ? intl.formatMessage(messages.loadingProfiles)
                            : !isValidated
                              ? intl.formatMessage(messages.testFirstProfiles)
                              : intl.formatMessage(messages.selectProfile)}
                        </option>
                        {testResponse?.profiles
                          .filter((profile) => profile.format === format.format)
                          .toSorted((a, b) =>
                            a.name.localeCompare(b.name, intl.locale, {
                              numeric: true,
                              sensitivity: 'base',
                            })
                          )
                          .map((profile) => (
                            <option key={profile.id} value={profile.id}>
                              {profile.name}
                            </option>
                          ))}
                      </Field>
                    </div>
                    {typeof errors[format.profileField] === 'string' &&
                      errors[format.profileField] &&
                      touched[format.profileField] && (
                        <div className="error">
                          {errors[format.profileField]}
                        </div>
                      )}
                  </div>
                </div>
                <div className="form-row">
                  <label
                    htmlFor={format.rootFolderField}
                    className="text-label"
                  >
                    {intl.formatMessage(messages.rootFolder)}
                    <span className="label-required">*</span>
                  </label>
                  <div className="form-input-area">
                    <div className="form-input-field">
                      <Field
                        as="select"
                        id={format.rootFolderField}
                        name={format.rootFolderField}
                        disabled={!isValidated || isTesting}
                      >
                        <option value="">
                          {isTesting
                            ? intl.formatMessage(messages.loadingRootFolders)
                            : !isValidated
                              ? intl.formatMessage(
                                  messages.testFirstRootFolders
                                )
                              : intl.formatMessage(messages.selectRootFolder)}
                        </option>
                        {testResponse?.rootFolders
                          .toSorted((a, b) =>
                            a.path.localeCompare(b.path, intl.locale, {
                              numeric: true,
                              sensitivity: 'base',
                            })
                          )
                          .map((folder) => (
                            <option key={folder.id} value={folder.path}>
                              {folder.path}
                            </option>
                          ))}
                      </Field>
                    </div>
                    {typeof errors[format.rootFolderField] === 'string' &&
                      errors[format.rootFolderField] &&
                      touched[format.rootFolderField] && (
                        <div className="error">
                          {errors[format.rootFolderField]}
                        </div>
                      )}
                  </div>
                </div>
              </div>
            ))}
            <div className="form-row">
              <label htmlFor="syncEnabled" className="checkbox-label">
                {intl.formatMessage(messages.syncEnabled)}
                <span className="label-tip">
                  {intl.formatMessage(messages.syncEnabledHelp)}
                </span>
              </label>
              <div className="form-input-area">
                <Field type="checkbox" id="syncEnabled" name="syncEnabled" />
              </div>
            </div>
          </div>
        </Modal>
      )}
    </Formik>
  );
};

export default NabusModal;
