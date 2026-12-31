import { getSettings } from '@server/lib/settings';

/**
 * Manga and comics sections (fork). Each needs its own switch, the books scriptorium connection (they reuse it),
 * and no `*_FORCE_DISABLED` environment variable.
 */
export function mangaForceDisabled(): boolean {
  return process.env.MANGA_FORCE_DISABLED?.toLowerCase() === 'true';
}

export function comicsForceDisabled(): boolean {
  return process.env.COMICS_FORCE_DISABLED?.toLowerCase() === 'true';
}

const scriptoriumConfigured = (): boolean =>
  !!getSettings().books.scriptorium.url;

export function mangaEnabled(): boolean {
  return (
    !mangaForceDisabled() &&
    !!getSettings().serials?.mangaEnabled &&
    scriptoriumConfigured()
  );
}

export function comicsEnabled(): boolean {
  return (
    !comicsForceDisabled() &&
    !!getSettings().serials?.comicsEnabled &&
    scriptoriumConfigured()
  );
}
