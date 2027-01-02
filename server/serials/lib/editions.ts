import { ScriptoriumError } from '@server/books/api/scriptorium';
import {
  EDITION_KINDS,
  type ComicEditionList,
  type EditionKind,
  type MangaEditionList,
  type MangaEditionVolumes,
  type SerialsClient,
} from '@server/serials/api/scriptorium';
import { z } from 'zod';

/**
 * Collected Editions (fork, catalog plan §7): scriptorium's edition lists for a series page. A series scriptorium
 * doesn't know (404) or a scriptorium without its catalog / MangaBaka (503) has no editions: an empty list, so the page
 * simply hides its Editions section.
 */
const orEmpty = async <T>(
  load: () => Promise<T | null>,
  empty: T
): Promise<T> => {
  try {
    return (await load()) ?? empty;
  } catch (error) {
    if (error instanceof ScriptoriumError && error.status === 503) {
      return empty;
    }
    throw error;
  }
};

/** `GET /api/v1/comics/series/:id/editions`: trades, hardcovers, omnibuses and compendiums collecting the series. */
export const comicEditions = async (
  client: SerialsClient,
  cvId: number
): Promise<ComicEditionList> => {
  const data = await orEmpty(() => client.getComicEditions(cvId), null);
  if (!data) {
    return { cvId, source: 'none', complete: true, editions: [], credits: [] };
  }
  return {
    ...data,
    credits: data.credits ?? [],
    // An edition without its own `source` (scriptorium before the Metron fill) came from the list's.
    editions: (data.editions ?? []).map((edition) => ({
      ...edition,
      source:
        edition.source ?? (data.source === 'none' ? undefined : data.source),
      collects: edition.collects ?? [],
      volumes: (edition.volumes ?? []).map((volume) => ({
        ...volume,
        contents: volume.contents ?? [],
        contentsKnown:
          volume.contentsKnown ?? (volume.contents ?? []).length > 0,
      })),
    })),
  };
};

/** `GET /api/v1/manga/series/:id/editions`: English publisher editions, Standard first. */
export const mangaEditions = async (
  client: SerialsClient,
  mbId: number
): Promise<MangaEditionList> => {
  const data = await orEmpty(() => client.getMangaEditions(mbId), null);
  return data
    ? { ...data, editions: data.editions ?? [], credits: data.credits ?? [] }
    : { mbId, editions: [], credits: [] };
};

/** `GET /api/v1/manga/series/:id/editions/:editionId/volumes`: one edition's books in its own numbering. */
export const mangaEditionVolumes = async (
  client: SerialsClient,
  mbId: number,
  editionId: string
): Promise<MangaEditionVolumes> => {
  const data = await orEmpty(
    () => client.getMangaEditionVolumes(mbId, editionId),
    null
  );
  return data
    ? { ...data, volumes: data.volumes ?? [], credits: data.credits ?? [] }
    : {
        mbId,
        collectionId: editionId,
        edition: null,
        volumes: [],
        credits: [],
      };
};

/** A scriptorium edition id: a ComicVine volume id, `metron-12` / `gcd-34`, or a MangaBaka collection UUID. */
export const EditionIdSchema = z
  .string()
  .trim()
  .regex(/^[\w.:-]{1,64}$/);

/** The edition a manga or comic request names (Thoth's `edition`, minus its own `id`). */
export const SerialEditionSchema = z.object({
  sourceId: EditionIdSchema.nullish(),
  name: z.string().trim().min(1).max(200),
  kind: z.enum(EDITION_KINDS),
  unitCount: z.number().int().positive().max(100000).nullish(),
});

export type SerialEditionBody = z.infer<typeof SerialEditionSchema>;

/** The edition as stored on `serial_request` and sent to Thoth; `null` = Standard. */
export interface SerialEdition {
  sourceId: string | null;
  name: string;
  kind: Exclude<EditionKind, 'standard'>;
  unitCount: number | null;
}

/**
 * The request's edition, or `null` for Standard: left out, null, or kind `standard` (manga's Standard edition is the
 * series' own volumes, today's request). `ok: false` when it is malformed; the caller reports that.
 */
export const parseSerialEdition = (
  value: unknown
): { ok: true; edition: SerialEdition | null } | { ok: false } => {
  if (value === undefined || value === null) {
    return { ok: true, edition: null };
  }
  const parsed = SerialEditionSchema.safeParse(value);
  if (!parsed.success) {
    return { ok: false };
  }
  const { sourceId, name, kind, unitCount } = parsed.data;
  if (kind === 'standard') {
    return { ok: true, edition: null };
  }
  return {
    ok: true,
    edition: {
      sourceId: sourceId ?? null,
      name,
      kind,
      unitCount: unitCount ?? null,
    },
  };
};
