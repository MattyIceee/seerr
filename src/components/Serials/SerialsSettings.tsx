import Alert from '@app/components/Common/Alert';
import useToasts from '@app/hooks/useToasts';
import defineMessages from '@app/utils/defineMessages';
import axios from 'axios';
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
});

interface SerialsSettingsView {
  mangaEnabled: boolean;
  comicsEnabled: boolean;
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

  if (!data) {
    return null;
  }

  const save = async (change: Partial<SerialsSettingsView>) => {
    try {
      const response = await axios.post<SerialsSettingsView>(
        '/api/v1/settings/serials',
        {
          mangaEnabled: data.mangaEnabled,
          comicsEnabled: data.comicsEnabled,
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
    </div>
  );
};

export default SerialsSettings;
