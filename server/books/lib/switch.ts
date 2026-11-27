import { getSettings } from '@server/lib/settings';

export function booksForceDisabled(): boolean {
  return process.env.BOOKS_FORCE_DISABLED?.toLowerCase() === 'true';
}

export function booksEnabled(): boolean {
  return !booksForceDisabled() && getSettings().books.enabled;
}
