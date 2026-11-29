import type {
  ScriptoriumBookSummary,
  ScriptoriumListSummary,
} from '@server/books/api/scriptorium';
import type { MediaStatus } from '@server/constants/media';

export interface BookListResult extends ScriptoriumBookSummary {
  mediaType: 'book';
  mediaInfo?: {
    status: MediaStatus;
  };
}

export const getBookListTitle = (
  list: Pick<ScriptoriumListSummary, 'name' | 'attribution'>
): string =>
  list.attribution ? `${list.name} — ${list.attribution}` : list.name;
