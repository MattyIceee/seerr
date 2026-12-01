import KavitaAPI, {
  KAVITA_BOOK_LIBRARY_TYPE,
  type KavitaClientConfig,
  type KavitaLibrary,
} from '@server/books/api/kavita';

const API_KEY_PLACEHOLDER = '********';

export interface KavitaBookLibrary {
  id: number;
  name: string;
}

export type KavitaTestResult =
  | { ok: true; expiresAt: string | null; libraries: KavitaBookLibrary[] }
  | { ok: false; error: string };

/** Kavita is configured once both a URL and an API key are stored. */
export const kavitaConfigured = (kavita: {
  url: string;
  apiKey: string;
}): boolean => Boolean(kavita.url?.trim() && kavita.apiKey?.trim());

/** Keeps only Kavita `Book` libraries, the only type that carries ebooks. */
export const filterBookLibraries = (
  libraries: KavitaLibrary[]
): KavitaBookLibrary[] =>
  libraries
    .filter((library) => library.type === KAVITA_BOOK_LIBRARY_TYPE)
    .map(({ id, name }) => ({ id, name }));

/**
 * Fills in a partial submission from stored settings. The placeholder the
 * settings GET returns for a masked key means "keep the stored key".
 */
export const resolveKavitaConfig = (
  submitted?: Partial<KavitaClientConfig>,
  stored: KavitaClientConfig = { url: '', apiKey: '' }
): KavitaClientConfig => {
  const submittedKey = submitted?.apiKey;
  return {
    url: submitted?.url?.trim() || stored.url,
    apiKey:
      submittedKey === undefined || submittedKey === API_KEY_PLACEHOLDER
        ? stored.apiKey
        : submittedKey,
  };
};

/**
 * Checks the key (authentication plus its expiry) and lists the Book libraries.
 * Keys expire, so the expiry is reported to the admin.
 */
export const testKavita = async (
  config: KavitaClientConfig
): Promise<KavitaTestResult> => {
  try {
    const client = new KavitaAPI(config);
    // Sequential: the first call authenticates and fills the token cache.
    const expiry = await client.getAuthKeyExpiry();
    const libraries = await client.getLibraries();

    return {
      ok: true,
      expiresAt: expiry.expiresAt ?? null,
      libraries: filterBookLibraries(libraries),
    };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : 'Unable to communicate with Kavita.',
    };
  }
};
