import type { BooksSettings } from '@server/lib/settings';
import type { AxiosInstance } from 'axios';
import axios from 'axios';

export interface BulkGrantResult {
  granted: number;
  alreadyDone: boolean;
}

export type BooksSettingsSaveResult =
  | {
      ok: true;
      settings: BooksSettings;
      bulkGrant?: BulkGrantResult;
    }
  | {
      ok: false;
      settingsSaved: boolean;
      error: unknown;
    };

export const saveBooksSettings = async (
  current: BooksSettings,
  submitted: BooksSettings,
  bulkGrantRequested: boolean,
  requester: Pick<AxiosInstance, 'post'> = axios
): Promise<BooksSettingsSaveResult> => {
  let settings: BooksSettings;

  try {
    const response = await requester.post<BooksSettings>(
      '/api/v1/settings/books',
      submitted
    );
    settings = response.data;
  } catch (error) {
    return { ok: false, settingsSaved: false, error };
  }

  if (
    !current.enabled &&
    submitted.enabled &&
    !current.bulkGrantDone &&
    bulkGrantRequested
  ) {
    try {
      const response = await requester.post<BulkGrantResult>(
        '/api/v1/book/permissions/bulk-grant'
      );
      return {
        ok: true,
        settings: { ...settings, bulkGrantDone: true },
        bulkGrant: response.data,
      };
    } catch (error) {
      return { ok: false, settingsSaved: true, error };
    }
  }

  return { ok: true, settings };
};
