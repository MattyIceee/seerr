import ExternalAPI from '@server/api/externalapi';
import { getSettings } from '@server/lib/settings';
import type { AxiosRequestConfig } from 'axios';

/** Kavita `LibraryType.Book`. Only these libraries carry ebooks. */
export const KAVITA_BOOK_LIBRARY_TYPE = 2;
/** Kavita `SeriesFilterField.Libraries`. */
const FILTER_FIELD_LIBRARIES = 19;
/** Kavita `FilterComparison.Equal`. */
const FILTER_COMPARISON_EQUAL = 0;
/** Kavita `FilterCombination.And`. */
const FILTER_COMBINATION_AND = 1;

export const KAVITA_PAGE_SIZE = 100;
const PLUGIN_NAME = 'Seerr';

export interface KavitaClientConfig {
  url: string;
  apiKey: string;
  timeout?: number;
}

export interface KavitaLibrary {
  id: number;
  name: string;
  type: number;
}

export interface KavitaAuthKeyExpiry {
  expiresAt: string | null;
}

export interface KavitaSeries {
  id: number;
  name: string;
  libraryId: number;
  folderPath?: string | null;
  lowestFolderPath?: string | null;
  lastChapterAddedUtc?: string | null;
}

export interface KavitaChapter {
  id: number;
  isbn?: string | null;
  /** Chapter or issue number; Kavita's default chapter (a whole volume) is -100000. */
  minNumber?: number;
  maxNumber?: number;
  isSpecial?: boolean;
  /** ComicInfo `<Web>` links, comma-separated. */
  webLinks?: string | null;
}

export interface KavitaVolume {
  id: number;
  seriesId: number;
  /** Volume number; loose chapters and issues sit in volume -100000. */
  minNumber?: number;
  name?: string;
  chapters: KavitaChapter[];
}

export class KavitaError extends Error {
  constructor(
    public readonly status: number,
    message: string
  ) {
    super(message);
    this.name = 'KavitaError';
  }
}

/**
 * JWT cache shared by every client for the same server and key, so scheduled
 * scans reuse one token instead of authenticating on each run.
 */
const tokenCache = new Map<string, string>();

export const clearKavitaTokenCache = (): void => {
  tokenCache.clear();
};

const libraryFilter = (libraryId: number) => ({
  id: 0,
  name: '',
  statements: [
    {
      comparison: FILTER_COMPARISON_EQUAL,
      field: FILTER_FIELD_LIBRARIES,
      value: String(libraryId),
    },
  ],
  combination: FILTER_COMBINATION_AND,
  sortOptions: null,
  limitTo: 0,
});

class KavitaAPI extends ExternalAPI {
  private readonly apiKey: string;
  private readonly cacheKey: string;

  constructor({ url, apiKey, timeout }: KavitaClientConfig) {
    const normalizedUrl = url.replace(/\/+$/, '');
    super(
      normalizedUrl,
      {},
      {
        timeout: timeout ?? getSettings().network.apiRequestTimeout,
      }
    );
    this.apiKey = apiKey;
    this.cacheKey = `${normalizedUrl}\n${apiKey}`;
  }

  private async authenticate(): Promise<string> {
    try {
      const response = await this.axios.post<{ token?: string }>(
        '/api/Plugin/authenticate',
        undefined,
        {
          params: { apiKey: this.apiKey, pluginName: PLUGIN_NAME },
          headers: { 'x-api-key': this.apiKey },
        }
      );
      const token = response.data?.token;
      if (!token) {
        throw new KavitaError(0, 'Kavita did not return an access token.');
      }
      tokenCache.set(this.cacheKey, token);
      return token;
    } catch (error) {
      throw this.toError(error);
    }
  }

  private async getToken(): Promise<string> {
    return tokenCache.get(this.cacheKey) ?? this.authenticate();
  }

  private async request<T>(
    config: AxiosRequestConfig,
    retried = false
  ): Promise<T> {
    const token = await this.getToken();

    try {
      const response = await this.axios.request<T>({
        ...config,
        headers: { ...config.headers, Authorization: `Bearer ${token}` },
      });
      return response.data;
    } catch (error) {
      if (error?.response?.status === 401 && !retried) {
        // The JWT expired or was revoked: drop it and authenticate once more.
        tokenCache.delete(this.cacheKey);
        return this.request<T>(config, true);
      }
      throw this.toError(error);
    }
  }

  private toError(error: unknown): KavitaError {
    if (error instanceof KavitaError) {
      return error;
    }

    const status =
      typeof (error as { response?: { status?: unknown } })?.response
        ?.status === 'number'
        ? (error as { response: { status: number } }).response.status
        : 0;

    if (status === 401) {
      return new KavitaError(status, 'Kavita rejected the API key.');
    }

    if (status > 0) {
      return new KavitaError(
        status,
        `Kavita returned an error (HTTP ${status}).`
      );
    }

    return new KavitaError(status, 'Unable to communicate with Kavita.');
  }

  /**
   * Verifies the key and returns when it expires (null means never). Kavita
   * reads the key from this request and answers 400 when only a JWT is sent.
   */
  public async getAuthKeyExpiry(): Promise<KavitaAuthKeyExpiry> {
    return this.request<KavitaAuthKeyExpiry>({
      method: 'GET',
      url: '/api/plugin/authkey-expires',
      headers: { 'x-api-key': this.apiKey },
    });
  }

  public async getLibraries(): Promise<KavitaLibrary[]> {
    return this.request<KavitaLibrary[]>({
      method: 'GET',
      url: '/api/Library/libraries',
    });
  }

  /** Series recently added or updated, newest first (assumed). Filtered to one library. */
  public async getRecentlyAddedSeries(
    libraryId: number,
    pageNumber = 1,
    pageSize = KAVITA_PAGE_SIZE
  ): Promise<KavitaSeries[]> {
    return this.request<KavitaSeries[]>({
      method: 'POST',
      url: '/api/Series/recently-added-v2',
      params: { PageNumber: pageNumber, PageSize: pageSize },
      data: libraryFilter(libraryId),
    });
  }

  public async getLibrarySeries(
    libraryId: number,
    pageNumber = 1,
    pageSize = KAVITA_PAGE_SIZE
  ): Promise<KavitaSeries[]> {
    return this.request<KavitaSeries[]>({
      method: 'POST',
      url: '/api/Series/all-v2',
      params: { PageNumber: pageNumber, PageSize: pageSize },
      data: libraryFilter(libraryId),
    });
  }

  public async getVolumes(seriesId: number): Promise<KavitaVolume[]> {
    return this.request<KavitaVolume[]>({
      method: 'GET',
      url: '/api/Series/volumes',
      params: { seriesId },
    });
  }

  public async getSeries(seriesId: number): Promise<KavitaSeries | null> {
    try {
      return await this.request<KavitaSeries>({
        method: 'GET',
        url: `/api/Series/${seriesId}`,
      });
    } catch (error) {
      if (error instanceof KavitaError && error.status === 404) {
        return null;
      }
      throw error;
    }
  }
}

export default KavitaAPI;
