import ExternalAPI from '@server/api/externalapi';
import { getSettings } from '@server/lib/settings';
import type { AxiosRequestConfig } from 'axios';

export interface ScriptoriumAuthorSummary {
  id: number;
  name: string;
}

export interface ScriptoriumSeriesSummary {
  id: number;
  name: string;
  position: number;
}

export interface ScriptoriumTag {
  slug: string;
  name: string;
  type: string;
}

export interface ScriptoriumBookSummary {
  id: number;
  title: string;
  subtitle: string | null;
  authors: ScriptoriumAuthorSummary[];
  releaseYear?: number | null;
  coverUrl?: string | null;
  rating?: number | null;
  usersCount: number;
  hasAudiobook: boolean;
  hasEbook: boolean;
  series: ScriptoriumSeriesSummary[];
}

export interface ScriptoriumEdition {
  id: number;
  bookId: number;
  format: 'audiobook' | 'ebook' | 'physical' | 'unknown';
  title?: string | null;
  subtitle?: string | null;
  asin?: string | null;
  isbn13?: string | null;
  isbn10?: string | null;
  audioSeconds?: number | null;
  pages?: number | null;
  language?: string | null;
  publisher?: string | null;
  releaseDate?: string | null;
  editionFormat?: string | null;
  narrators: string[];
  usersCount: number;
  coverUrl?: string | null;
}

export interface ScriptoriumBook extends ScriptoriumBookSummary {
  description?: string | null;
  pages?: number | null;
  audioSeconds?: number | null;
  ratingsCount: number;
  tags: ScriptoriumTag[];
  similarIds: number[];
  editions: {
    audiobook: ScriptoriumEdition[];
    ebook: ScriptoriumEdition[];
    physical?: ScriptoriumEdition[];
    unknown?: ScriptoriumEdition[];
  };
  preferredEditions: {
    audiobook?: number | null;
    ebook?: number | null;
  };
  fetchedAt: string;
}

export interface ScriptoriumPagedResponse<T> {
  page: number;
  totalPages: number;
  totalResults: number;
  results: T[];
}

export type ScriptoriumSearchResult =
  | ({ mediaType: 'book' } & ScriptoriumBookSummary)
  | {
      mediaType: 'person';
      id: number;
      name: string;
      booksCount: number;
      coverUrl?: string | null;
    }
  | {
      mediaType: 'collection';
      id: number;
      name: string;
      authorName?: string | null;
      booksCount: number;
    };

export interface ScriptoriumAuthor extends ScriptoriumAuthorSummary {
  bio?: string | null;
  bornYear?: number | null;
  deathYear?: number | null;
  booksCount: number;
  coverUrl?: string | null;
  identifiers: Record<string, unknown>;
}

export interface ScriptoriumSeries {
  id: number;
  name: string;
  authorName?: string | null;
  booksCount: number;
  primaryBooksCount: number;
  isCompleted?: boolean | null;
  books: ScriptoriumBookSummary[];
}

export interface ScriptoriumListSummary {
  slug: string;
  name: string;
  kind: 'trending' | 'bestseller' | 'upcoming' | 'curated';
  formatScope: 'any' | 'audiobook' | 'ebook';
  source: string;
  refreshedAt?: string | null;
  attribution?: string | null;
}

export interface ScriptoriumListEntry {
  rank: number;
  book?: ScriptoriumBookSummary | null;
}

export type ScriptoriumLookup =
  | {
      scheme: 'isbn' | 'isbn13' | 'isbn10' | 'asin';
      value: string;
      found: true;
      edition: ScriptoriumEdition;
      book: ScriptoriumBookSummary;
      source: 'hardcover' | 'audible' | 'nabus';
    }
  | {
      scheme: 'isbn' | 'isbn13' | 'isbn10' | 'asin';
      value: string;
      found: false;
      edition?: null;
      book?: null;
      source?: string;
    };

export interface ScriptoriumWhoami {
  name?: string;
  [key: string]: unknown;
}

export interface ScriptoriumClientConfig {
  url: string;
  apiKey: string;
  timeout?: number;
}

export class ScriptoriumError extends Error {
  constructor(
    public readonly status: number,
    message: string
  ) {
    super(message);
    this.name = 'ScriptoriumError';
  }
}

const RETRYABLE_STATUSES = new Set([408, 503]);
const MAX_RETRY_AFTER_MS = 5000;

const retryDelay = (retryAfter: unknown): number => {
  if (retryAfter === undefined || retryAfter === null || retryAfter === '') {
    return 0;
  }

  const seconds = Number(retryAfter);
  const delay = Number.isFinite(seconds)
    ? seconds * 1000
    : Math.max(0, Date.parse(String(retryAfter)) - Date.now());

  return Math.min(Number.isFinite(delay) ? delay : 0, MAX_RETRY_AFTER_MS);
};

const sleep = (delay: number): Promise<void> =>
  delay > 0
    ? new Promise((resolve) => {
        setTimeout(resolve, delay);
      })
    : Promise.resolve();

class ScriptoriumAPI extends ExternalAPI {
  constructor({ url, apiKey, timeout }: ScriptoriumClientConfig) {
    const normalizedUrl = url.replace(/\/+$/, '');
    super(
      normalizedUrl,
      {},
      {
        headers: { 'X-Api-Key': apiKey },
        timeout: timeout ?? getSettings().network.apiRequestTimeout,
      }
    );
  }

  private async request<T>(
    endpoint: string,
    config?: AxiosRequestConfig
  ): Promise<T> {
    try {
      return await this.requestWithRetry<T>(endpoint, config);
    } catch (error) {
      if (error instanceof ScriptoriumError) {
        throw error;
      }

      const status =
        typeof error?.response?.status === 'number'
          ? error.response.status
          : typeof error?.status === 'number'
            ? error.status
            : 0;
      throw new ScriptoriumError(
        status,
        'Unable to communicate with scriptorium.'
      );
    }
  }

  private async requestWithRetry<T>(
    endpoint: string,
    config?: AxiosRequestConfig
  ): Promise<T> {
    try {
      const response = await this.axios.get<T>(endpoint, config);
      return response.data;
    } catch (error) {
      const status = error?.response?.status;
      if (!RETRYABLE_STATUSES.has(status)) {
        throw error;
      }

      await sleep(retryDelay(error.response?.headers?.['retry-after']));
      const response = await this.axios.get<T>(endpoint, config);
      return response.data;
    }
  }

  private async getResource<T>(
    endpoint: string,
    config?: AxiosRequestConfig
  ): Promise<T | null> {
    try {
      return await this.request<T>(endpoint, config);
    } catch (error) {
      if (error instanceof ScriptoriumError && error.status === 404) {
        return null;
      }
      throw error;
    }
  }

  public async whoami(): Promise<ScriptoriumWhoami> {
    return this.request<ScriptoriumWhoami>('/v1/whoami');
  }

  public getBook = async (id: number): Promise<ScriptoriumBook | null> =>
    this.getResource<ScriptoriumBook>(`/v1/books/${id}`);

  public getBooksBatch = async (
    ids: number[]
  ): Promise<ScriptoriumBookSummary[]> => {
    if (ids.length > 100) {
      throw new Error('A scriptorium book batch cannot exceed 100 IDs.');
    }

    const data = await this.request<
      | ScriptoriumBookSummary[]
      | ScriptoriumPagedResponse<ScriptoriumBookSummary>
    >('/v1/books/batch', { params: { ids: ids.join(',') } });

    return Array.isArray(data) ? data : data.results;
  };

  public getEdition = async (id: number): Promise<ScriptoriumEdition | null> =>
    this.getResource<ScriptoriumEdition>(`/v1/editions/${id}`);

  public getAuthor = async (id: number): Promise<ScriptoriumAuthor | null> =>
    this.getResource<ScriptoriumAuthor>(`/v1/authors/${id}`);

  public getAuthorBooks = async (
    id: number,
    page = 1
  ): Promise<ScriptoriumPagedResponse<ScriptoriumBookSummary>> =>
    this.request<ScriptoriumPagedResponse<ScriptoriumBookSummary>>(
      `/v1/authors/${id}/books`,
      { params: { page } }
    );

  public getSeries = async (id: number): Promise<ScriptoriumSeries | null> =>
    this.getResource<ScriptoriumSeries>(`/v1/series/${id}`);

  public search = async (
    query: string,
    options: { type?: 'all' | 'book' | 'author' | 'series'; page?: number } = {}
  ): Promise<ScriptoriumPagedResponse<ScriptoriumSearchResult>> =>
    this.request<ScriptoriumPagedResponse<ScriptoriumSearchResult>>(
      '/v1/search',
      {
        params: {
          q: query,
          type: options.type ?? 'all',
          page: options.page ?? 1,
        },
      }
    );

  public lookup = async (identifier: {
    scheme: 'isbn' | 'isbn13' | 'isbn10' | 'asin';
    value: string;
  }): Promise<ScriptoriumLookup | null> =>
    this.getResource<ScriptoriumLookup>('/v1/lookup', {
      params: {
        [identifier.scheme === 'isbn13' || identifier.scheme === 'isbn10'
          ? 'isbn'
          : identifier.scheme]: identifier.value,
      },
    });

  public getLists = async (): Promise<ScriptoriumListSummary[]> =>
    this.request<ScriptoriumListSummary[]>('/v1/lists');

  public getList = async (
    slug: string,
    page = 1
  ): Promise<ScriptoriumPagedResponse<ScriptoriumListEntry> | null> =>
    this.getResource<ScriptoriumPagedResponse<ScriptoriumListEntry>>(
      `/v1/lists/${encodeURIComponent(slug)}`,
      { params: { page } }
    );

  public getSimilar = async (
    id: number,
    page = 1
  ): Promise<ScriptoriumPagedResponse<ScriptoriumBookSummary>> =>
    this.request<ScriptoriumPagedResponse<ScriptoriumBookSummary>>(
      `/v1/books/${id}/similar`,
      { params: { page } }
    );
}

export default ScriptoriumAPI;
