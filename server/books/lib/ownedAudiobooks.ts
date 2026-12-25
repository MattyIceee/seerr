import NabusAPI from '@server/books/api/nabus';
import { getSettings } from '@server/lib/settings';
import logger from '@server/logger';

/** Finds the ASIN of the recording a media server file is, if nabus knows it. */
export type AsinLookup = (filePath: string) => string | undefined;

/**
 * nabus and the media server mount the library at different places, so files are
 * compared by their folder and name. The folder carries the Hardcover token.
 */
const fileKey = (filePath: string): string =>
  filePath
    .replace(/\\/g, '/')
    .split('/')
    .filter(Boolean)
    .slice(-2)
    .join('/')
    .normalize('NFC')
    .toLowerCase();

/**
 * Asks every nabus server which recordings it has. The media server decides
 * whether a book is available; this only says which edition it is, so a scan
 * goes on without it.
 */
export const loadOwnedAsins = async (): Promise<AsinLookup> => {
  const asins = new Map<string, string>();

  for (const server of getSettings().books.nabus) {
    try {
      const nabus = new NabusAPI({
        apiKey: server.apiKey,
        url: NabusAPI.buildUrl(server),
      });

      for (const { asin, path } of await nabus.getLibraryAudiobooks()) {
        asins.set(fileKey(path), asin);
      }
    } catch (e) {
      logger.warn(
        `Could not ask nabus server "${server.name}" which audiobook editions it has`,
        { label: 'Books', errorMessage: e.message }
      );
    }
  }

  return (filePath) => asins.get(fileKey(filePath));
};
