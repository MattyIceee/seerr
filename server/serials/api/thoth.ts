import ExternalAPI from '@server/api/externalapi';
import { getSettings } from '@server/lib/settings';

/** Thoth's Seerr contract (thoth-vault `docs/seerr-contract.md`), the parts Seerr uses. */
export type ThothKind = 'manga' | 'novel' | 'comic';

export interface ThothRootFolder {
  id: number;
  path: string;
  kind: ThothKind;
}

export interface ThothProfile {
  id: number;
  name: string;
  kind: ThothKind;
}

export interface ThothRequestBody {
  mediaType: 'manga' | 'comic';
  externalId: string;
  rootFolder: string;
  profileId: number;
  seerrRequestId: number;
  unitKind?: string | null;
  fromUnit?: string | null;
  toUnit?: string | null;
  extraUnits?: string[];
  followFuture?: boolean;
  isLoose?: boolean;
  tradeCvIssueId?: number | null;
  /** The collected edition (catalog plan §7); left out = Standard. */
  edition?: ThothEditionBody;
}

/** Thoth's `EditionBody` (thoth-vault `src/api/editions.rs`), as Seerr sends it (never Thoth's own `id`). */
export interface ThothEditionBody {
  sourceId?: string;
  name: string;
  /** snake_case: colour, omnibus, kanzenban, deluxe, definitive, new_edition, box_set, tpb, hardcover, compendium. */
  kind: string;
  unitCount?: number;
}

export type ThothRequestStatus =
  | 'wanted'
  | 'downloading'
  | 'available'
  | 'failed'
  | 'cancelled';

export interface ThothRequest {
  id: number;
  seriesId: number;
  externalId: string;
  kind: ThothKind;
  follow: boolean;
  status: ThothRequestStatus;
  /** Thoth's id of the request's edition; null = Standard (catalog plan §7). */
  editionId?: number | null;
}

export interface ThothConfig {
  url: string;
  apiKey: string;
  timeout?: number;
}

class ThothAPI extends ExternalAPI {
  constructor({ url, apiKey, timeout }: ThothConfig) {
    super(
      `${url.replace(/\/+$/, '')}/api/v1`,
      {},
      {
        headers: { 'X-Api-Key': apiKey },
        timeout: timeout ?? getSettings().network.apiRequestTimeout,
      }
    );
  }

  private async call<T>(what: string, run: () => Promise<{ data: T }>) {
    try {
      return (await run()).data;
    } catch (error) {
      throw new Error(`[thoth] Failed to ${what}: ${error.message}`, {
        cause: error,
      });
    }
  }

  public getSystemStatus = () =>
    this.call('retrieve system status', () =>
      this.axios.get<{ version: string; healthy: boolean }>('/system/status')
    );

  public getRootFolders = () =>
    this.call('retrieve root folders', () =>
      this.axios.get<ThothRootFolder[]>('/rootfolders')
    );

  public getProfiles = () =>
    this.call('retrieve profiles', () =>
      this.axios.get<ThothProfile[]>('/profiles')
    );

  /** Idempotent on `seerrRequestId`: a repeat answers the stored request. */
  public addRequest = (body: ThothRequestBody) =>
    this.call('add request', () =>
      this.axios.post<ThothRequest>('/requests', body)
    );

  public getRequest = (id: number) =>
    this.call('retrieve request', () =>
      this.axios.get<ThothRequest>(`/requests/${id}`)
    );
}

export type ThothClient = Pick<
  ThothAPI,
  | 'getSystemStatus'
  | 'getRootFolders'
  | 'getProfiles'
  | 'addRequest'
  | 'getRequest'
>;

export const thothConfigured = (): boolean => {
  const { thoth } = getSettings().serials;
  return !!thoth?.url && !!thoth?.apiKey;
};

export const createThothClient = (): ThothClient =>
  new ThothAPI(getSettings().serials.thoth);

export default ThothAPI;
