import ScriptoriumAPI, {
  type ScriptoriumClientConfig,
  type ScriptoriumWhoami,
} from '@server/books/api/scriptorium';

const API_KEY_PLACEHOLDER = '********';

export const scriptoriumApiKeyPlaceholder = API_KEY_PLACEHOLDER;

export const preserveScriptoriumApiKey = (
  submittedApiKey: string,
  storedApiKey: string
): string =>
  submittedApiKey === API_KEY_PLACEHOLDER ? storedApiKey : submittedApiKey;

export const resolveScriptoriumConfig = (
  submitted?: Partial<ScriptoriumClientConfig>,
  stored: ScriptoriumClientConfig = { url: '', apiKey: '' }
): ScriptoriumClientConfig => ({
  url: submitted?.url?.trim() || stored.url,
  apiKey: preserveScriptoriumApiKey(
    submitted?.apiKey ?? stored.apiKey,
    stored.apiKey
  ),
});

export const testScriptorium = async (
  config: ScriptoriumClientConfig
): Promise<
  { ok: true; client: ScriptoriumWhoami } | { ok: false; error: string }
> => {
  try {
    const client = await new ScriptoriumAPI(config).whoami();
    return { ok: true, client };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : 'Unable to communicate with scriptorium.',
    };
  }
};
