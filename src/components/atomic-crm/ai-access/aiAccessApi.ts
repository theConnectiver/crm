import {
  createHttpClient,
  type HttpClient,
} from "../providers/http/httpClient";

export type KeyScope = "read" | "write";

export type ApiKey = {
  id: number;
  name: string;
  scope: KeyScope;
  /** Absent (null) means the key reaches every domain. */
  domains: string[] | null;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
};

/** The create answer: the only place the secret ever appears. */
export type NewKey = ApiKey & { token: string };

export type AccessInfo = { apiUrl: string | null; domains: string[] };

export type LogEntry = {
  id: number;
  at: string;
  actor: string | null;
  keyId: number;
  action: string;
  entity: string;
  recordId: number;
};

/** Client of the `/api/admin/ai-access` routes (super-admin session only). */
export const createAiAccessApi = (client: HttpClient = createHttpClient()) => {
  const base = "/api/admin/ai-access";
  return {
    async info(): Promise<AccessInfo> {
      return (await client.request<AccessInfo>(base)).data;
    },
    async keys(): Promise<ApiKey[]> {
      return (await client.request<ApiKey[]>(`${base}/keys`)).data;
    },
    async create(json: {
      name: string;
      scope: KeyScope;
      domains?: string[];
    }): Promise<NewKey> {
      return (
        await client.request<NewKey>(`${base}/keys`, { method: "POST", json })
      ).data;
    },
    async revoke(id: number): Promise<void> {
      await client.request(`${base}/keys/${id}`, { method: "DELETE" });
    },
    async log(keyId?: number): Promise<LogEntry[]> {
      const query = keyId === undefined ? "" : `?key=${keyId}`;
      return (await client.request<LogEntry[]>(`${base}/log${query}`)).data;
    },
  };
};

export type AiAccessApi = ReturnType<typeof createAiAccessApi>;

/** Domains a limited key can be given: search, activity and attachments are not offered. */
export const LIMITABLE_EXCLUDED = ["search", "activity", "attachments"];
