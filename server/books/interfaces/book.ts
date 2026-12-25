import type {
  ScriptoriumAuthor,
  ScriptoriumBook,
  ScriptoriumBookSummary,
  ScriptoriumEdition,
  ScriptoriumPagedResponse,
  ScriptoriumSeries,
} from '@server/books/api/scriptorium';
import type { MediaStatus, MediaType } from '@server/constants/media';
import type Media from '@server/entity/Media';
import type { MediaRequest } from '@server/entity/MediaRequest';
import type EditionRequest from '@server/entity/books/EditionRequest';

export interface BookEdition extends ScriptoriumEdition {
  status?: MediaStatus;
}

export interface BookAudioChoice {
  asin: string;
  title: string;
  subtitle?: string | null;
  authors: string[];
  narrators: string[];
  coverUrl?: string | null;
  releaseDate?: string | null;
  runtimeMin?: number | null;
  audioSeconds?: number | null;
  language?: string | null;
  abridged?: boolean | null;
  /** Audible listeners' rating, 0-5. */
  rating?: number | null;
  ratingsCount?: number;
  /** Whether the title is the book's own, not another title by the author. */
  titleMatch?: boolean;
  hardcoverEditionId?: number | null;
  status?: MediaStatus;
}

export interface BookEditions {
  audiobook: BookEdition[];
  ebook: BookEdition[];
  physical?: BookEdition[];
  unknown?: BookEdition[];
}

export type BookEditionRequest = Omit<EditionRequest, 'request'> & {
  /** Availability of the requested edition, when listed with its request. */
  editionStatus?: MediaStatus;
};

export interface BookRequestBody {
  hardcoverId: number;
  editions: {
    format: 'audiobook' | 'ebook';
    hardcoverEditionId?: number;
    asin?: string;
  }[];
}

export interface BookQuotaResponse {
  limit?: number;
  days?: number;
  used: number;
  remaining?: number;
  restricted: boolean;
}

export interface BookMediaRequest extends MediaRequest {
  type: MediaType.BOOK;
  editionRequests: BookEditionRequest[];
}

export interface BookMedia extends Media {
  requests: BookMediaRequest[];
}

export interface BookDetails extends Omit<ScriptoriumBook, 'editions'> {
  editions: BookEditions;
  mediaInfo?: BookMedia;
}

export interface BookSummary extends ScriptoriumBookSummary {
  mediaType: 'book';
  mediaInfo?: BookMedia;
}

export type BookAuthorDetails = ScriptoriumAuthor;

export type BookAuthorBooksResponse = ScriptoriumPagedResponse<BookSummary>;

export interface BookSeriesBook extends BookSummary {
  position?: number;
}

export interface BookSeriesDetails extends Omit<ScriptoriumSeries, 'books'> {
  books: BookSeriesBook[];
}
