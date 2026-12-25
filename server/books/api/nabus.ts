import ExternalAPI from '@server/api/externalapi';
import type { NabusSettings } from '@server/lib/settings';
import { getSettings } from '@server/lib/settings';

export type NabusFormat = 'audiobook' | 'ebook';

export interface NabusSystemStatus {
  version: string;
  healthy: boolean;
}

export interface NabusRootFolder {
  id: number;
  path: string;
}

export interface NabusProfile {
  id: number;
  name: string;
  format: NabusFormat;
}

export interface NabusRequest {
  id: number;
  status: string;
}

export interface NabusRequestOptions {
  hardcoverBookId: number;
  hardcoverEditionId?: number | null;
  asin?: string | null;
  format: NabusFormat;
  rootFolder: string;
  profileId: number;
  seerrRequestId: number;
}

export interface NabusQueueItem {
  externalId: number | null;
  asin?: string | null;
  hardcoverBookId?: number | null;
  size: number;
  sizeLeft: number;
  status: string;
  /** `HH:MM:SS`, or null while nothing is downloading. */
  timeLeft: string | null;
  /** RFC 3339, or null while unknown (searching, queued). */
  estimatedCompletionTime: string | null;
  title: string;
  /** Download client id, or null before the book is grabbed. */
  downloadId: string | null;
}

export interface NabusLibraryAudiobook {
  hardcoverBookId: number;
  /** Can be the closest Hardcover edition instead of the recording itself. */
  hardcoverEditionId: number | null;
  asin: string;
  path: string;
}

export interface NabusClientConfig {
  url: string;
  apiKey: string;
  timeout?: number;
}

class NabusAPI extends ExternalAPI {
  static buildUrl(
    settings: Pick<NabusSettings, 'hostname' | 'port' | 'useSsl' | 'baseUrl'>,
    path = ''
  ): string {
    return `${settings.useSsl ? 'https' : 'http'}://${settings.hostname}:${
      settings.port
    }${settings.baseUrl ?? ''}/api/v1${path}`;
  }

  constructor({ url, apiKey, timeout }: NabusClientConfig) {
    super(
      url.replace(/\/+$/, ''),
      {},
      {
        headers: { 'X-Api-Key': apiKey },
        timeout: timeout ?? getSettings().network.apiRequestTimeout,
      }
    );
  }

  public async getSystemStatus(): Promise<NabusSystemStatus> {
    try {
      const response =
        await this.axios.get<NabusSystemStatus>('/system/status');
      return response.data;
    } catch (error) {
      throw new Error(
        `[nabus] Failed to retrieve system status: ${error.message}`,
        {
          cause: error,
        }
      );
    }
  }

  public async getRootFolders(): Promise<NabusRootFolder[]> {
    try {
      const response = await this.axios.get<NabusRootFolder[]>('/rootfolders');
      return response.data;
    } catch (error) {
      throw new Error(
        `[nabus] Failed to retrieve root folders: ${error.message}`,
        {
          cause: error,
        }
      );
    }
  }

  public async getProfiles(): Promise<NabusProfile[]> {
    try {
      const response = await this.axios.get<NabusProfile[]>('/profiles');
      return response.data;
    } catch (error) {
      throw new Error(`[nabus] Failed to retrieve profiles: ${error.message}`, {
        cause: error,
      });
    }
  }

  public async addRequest(options: NabusRequestOptions): Promise<NabusRequest> {
    try {
      const response = await this.axios.post<NabusRequest>(
        '/requests',
        options
      );
      return response.data;
    } catch (error) {
      throw new Error(`[nabus] Failed to add request: ${error.message}`, {
        cause: error,
      });
    }
  }

  public async cancelRequest(id: number): Promise<void> {
    try {
      await this.axios.delete(`/requests/${id}`);
    } catch (error) {
      throw new Error(`[nabus] Failed to cancel request: ${error.message}`, {
        cause: error,
      });
    }
  }

  public async getLibraryAudiobooks(): Promise<NabusLibraryAudiobook[]> {
    try {
      const response =
        await this.axios.get<NabusLibraryAudiobook[]>('/library/audiobooks');
      return response.data;
    } catch (error) {
      throw new Error(
        `[nabus] Failed to retrieve library audiobooks: ${error.message}`,
        { cause: error }
      );
    }
  }

  public async getQueue(): Promise<NabusQueueItem[]> {
    try {
      const response = await this.axios.get<NabusQueueItem[]>('/queue');
      return response.data;
    } catch (error) {
      throw new Error(`[nabus] Failed to retrieve queue: ${error.message}`, {
        cause: error,
      });
    }
  }
}

export default NabusAPI;
