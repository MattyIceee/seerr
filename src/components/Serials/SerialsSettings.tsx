import Alert from '@app/components/Common/Alert';
import Button from '@app/components/Common/Button';
import useToasts from '@app/hooks/useToasts';
import defineMessages from '@app/utils/defineMessages';
import axios from 'axios';
import { useEffect, useState } from 'react';
import { useIntl } from 'react-intl';
import useSWR, { mutate as mutateGlobal } from 'swr';

const messages = defineMessages('components.Serials.SerialsSettings', {
  title: 'Manga & Comics',
  description:
    'Browse sections for manga and comics. They use the scriptorium connection above.',
  manga: 'Manga',
  comics: 'Comics',
  forceDisabled: 'Turned off by the server environment.',
  needsScriptorium: 'Configure and save the scriptorium connection first.',
  saved: 'Manga & comics settings saved.',
  failed: 'Something went wrong while saving manga & comics settings.',
  thoth: 'Thoth',
  thothDescription:
    'Thoth fetches requested manga and comics. Requests are sent to it once approved.',
  thothUrl: 'URL',
  thothApiKey: 'API Key',
  thothExternalUrl: 'External URL',
  thothExternalUrlTip:
    'The address your browser uses for Thoth, for "Open in Thoth" links. Leave empty to hide them.',
  followFuture: 'Follow new volumes and issues',
  followFutureTip:
    'A request that reaches the latest volume or issue also gets new ones as they come out.',
  test: 'Test',
  testing: 'Testing…',
  save: 'Save Thoth Settings',
  testOk: 'Connected to Thoth {version}.',
  testFailed: 'Unable to connect to Thoth.',
});

interface SerialsSettingsView {
  mangaEnabled: boolean;
  comicsEnabled: boolean;
  followFuture: boolean;
  thoth: { url: string; apiKey: string; externalUrl?: string };
  mangaForceDisabled: boolean;
  comicsForceDisabled: boolean;
  scriptoriumConfigured: boolean;
}

/** Settings → Books: the Manga and Comics switches (fork). Each switch saves at once. */
const SerialsSettings = () => {
  const intl = useIntl();
  const { addToast } = useToasts();
  const { data, mutate } = useSWR<SerialsSettingsView>(
    '/api/v1/settings/serials'
  );
  const [thoth, setThoth] = useState<SerialsSettingsView['thoth']>({
    url: '',
    apiKey: '',
    externalUrl: '',
  });
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    if (data) {
      setThoth(data.thoth);
    }
  }, [data]);

  if (!data) {
    return null;
  }

  const testThoth = async () => {
    setTesting(true);
    try {
      const response = await axios.post<{ version: string }>(
        '/api/v1/settings/serials/test-thoth',
        thoth
      );
      addToast(
        intl.formatMessage(messages.testOk, {
          version: response.data.version,
        }),
        { appearance: 'success', autoDismiss: true }
      );
    } catch {
      addToast(intl.formatMessage(messages.testFailed), {
        appearance: 'error',
        autoDismiss: true,
      });
    } finally {
      setTesting(false);
    }
  };

  const save = async (
    change: Partial<Omit<SerialsSettingsView, 'thoth'>> & {
      thoth?: SerialsSettingsView['thoth'];
    }
  ) => {
    try {
      const response = await axios.post<SerialsSettingsView>(
        '/api/v1/settings/serials',
        {
          mangaEnabled: data.mangaEnabled,
          comicsEnabled: data.comicsEnabled,
          followFuture: data.followFuture,
          thoth: data.thoth,
          ...change,
        }
      );
      await mutate(response.data, false);
      // Sidebar links and sliders read the public settings.
      mutateGlobal('/api/v1/settings/public');
      addToast(intl.formatMessage(messages.saved), {
        appearance: 'success',
        autoDismiss: true,
      });
    } catch {
      addToast(intl.formatMessage(messages.failed), {
        appearance: 'error',
        autoDismiss: true,
      });
    }
  };

  const toggle = (
    key: 'mangaEnabled' | 'comicsEnabled',
    forced: boolean,
    label: string
  ) => (
    <div className="form-row">
      <label htmlFor={`serials-${key}`} className="checkbox-label">
        {label}
        {forced && (
          <span className="label-tip">
            {intl.formatMessage(messages.forceDisabled)}
          </span>
        )}
      </label>
      <div className="form-input-area">
        <input
          type="checkbox"
          id={`serials-${key}`}
          checked={data[key]}
          disabled={forced}
          onChange={() => save({ [key]: !data[key] })}
        />
      </div>
    </div>
  );

  return (
    <div className="section" data-testid="serials-settings">
      <h3 className="heading">{intl.formatMessage(messages.title)}</h3>
      <p className="description">{intl.formatMessage(messages.description)}</p>
      {!data.scriptoriumConfigured && (
        <Alert title={intl.formatMessage(messages.needsScriptorium)} />
      )}
      {toggle(
        'mangaEnabled',
        data.mangaForceDisabled,
        intl.formatMessage(messages.manga)
      )}
      {toggle(
        'comicsEnabled',
        data.comicsForceDisabled,
        intl.formatMessage(messages.comics)
      )}
      <div className="form-row">
        <label htmlFor="serials-followFuture" className="checkbox-label">
          {intl.formatMessage(messages.followFuture)}
          <span className="label-tip">
            {intl.formatMessage(messages.followFutureTip)}
          </span>
        </label>
        <div className="form-input-area">
          <input
            type="checkbox"
            id="serials-followFuture"
            checked={data.followFuture}
            onChange={() => save({ followFuture: !data.followFuture })}
          />
        </div>
      </div>
      <h3 className="heading mt-6">{intl.formatMessage(messages.thoth)}</h3>
      <p className="description">
        {intl.formatMessage(messages.thothDescription)}
      </p>
      <div className="form-row">
        <label htmlFor="serials-thoth-url" className="text-label">
          {intl.formatMessage(messages.thothUrl)}
        </label>
        <div className="form-input-area">
          <div className="form-input-field">
            <input
              id="serials-thoth-url"
              type="text"
              value={thoth.url}
              onChange={(e) => setThoth({ ...thoth, url: e.target.value })}
            />
          </div>
        </div>
      </div>
      <div className="form-row">
        <label htmlFor="serials-thoth-apikey" className="text-label">
          {intl.formatMessage(messages.thothApiKey)}
        </label>
        <div className="form-input-area">
          <div className="form-input-field">
            <input
              id="serials-thoth-apikey"
              type="password"
              autoComplete="off"
              value={thoth.apiKey}
              onChange={(e) => setThoth({ ...thoth, apiKey: e.target.value })}
            />
          </div>
        </div>
      </div>
      <div className="form-row">
        <label htmlFor="serials-thoth-external-url" className="text-label">
          {intl.formatMessage(messages.thothExternalUrl)}
          <span className="label-tip">
            {intl.formatMessage(messages.thothExternalUrlTip)}
          </span>
        </label>
        <div className="form-input-area">
          <div className="form-input-field">
            <input
              id="serials-thoth-external-url"
              type="text"
              value={thoth.externalUrl ?? ''}
              onChange={(e) =>
                setThoth({ ...thoth, externalUrl: e.target.value })
              }
            />
          </div>
        </div>
      </div>
      <div className="actions">
        <div className="flex justify-end space-x-3">
          <Button
            buttonType="warning"
            disabled={testing || !thoth.url}
            onClick={() => testThoth()}
          >
            {intl.formatMessage(testing ? messages.testing : messages.test)}
          </Button>
          <Button buttonType="primary" onClick={() => save({ thoth })}>
            {intl.formatMessage(messages.save)}
          </Button>
        </div>
      </div>
    </div>
  );
};

export default SerialsSettings;
