import { MediaType } from '@server/constants/media';
import { getSettings } from '@server/lib/settings';
import type { Request } from 'express';

/**
 * Apps written for upstream Seerr (Homarr, Tracearr) reject a whole request
 * list when one row is a book: they know only movies and TV, and expect a
 * `tmdbId`. A caller that uses the API key and sends no `mediaType` therefore
 * gets no books. It asks for them with `mediaType=all` or `mediaType=book`.
 * Seerr's own UI uses a session and always gets everything. Manga and comics
 * (fork) are hidden the same way.
 */
export const hidesBooks = (req: Pick<Request, 'header' | 'query'>): boolean =>
  req.header('X-API-Key') === getSettings().main.apiKey && !req.query.mediaType;

/**
 * The join condition that makes `/request/count` count the same requests as
 * `/request` lists for this caller. It belongs on the join: the count route
 * calls `where()` for every number, which replaces earlier conditions.
 */
/** Request types that apps written for upstream Seerr cannot show. */
export const HIDDEN_TYPES = [MediaType.BOOK, MediaType.MANGA, MediaType.COMIC];

export const requestCountCondition = (
  req: Pick<Request, 'header' | 'query'>
): [
  condition?: string,
  parameters?: { countType: MediaType } | { countTypes: MediaType[] },
] => {
  if (hidesBooks(req)) {
    return [
      'request.type NOT IN (:...countTypes)',
      { countTypes: HIDDEN_TYPES },
    ];
  }

  const countType = Object.values(MediaType).find(
    (type) => type === req.query.mediaType
  );

  return countType ? ['request.type = :countType', { countType }] : [];
};
