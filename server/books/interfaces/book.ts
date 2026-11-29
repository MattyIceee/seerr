import type {
  ScriptoriumAuthor,
  ScriptoriumBook,
  ScriptoriumBookSummary,
  ScriptoriumEdition,
  ScriptoriumPagedResponse,
  ScriptoriumSeries,
} from '@server/books/api/scriptorium';
import type { MediaStatus } from '@server/constants/media';
import type Media from '@server/entity/Media';
import type { MediaRequest } from '@server/entity/MediaRequest';
import type EditionRequest from '@server/entity/books/EditionRequest';

export interface BookEdition extends ScriptoriumEdition {
  status?: MediaStatus;
}

export interface BookEditions {
  audiobook: BookEdition[];
  ebook: BookEdition[];
  physical?: BookEdition[];
  unknown?: BookEdition[];
}

export type BookEditionRequest = Omit<EditionRequest, 'request'>;

export interface BookMediaRequest extends MediaRequest {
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
