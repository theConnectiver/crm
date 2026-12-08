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

export type AccessInfo = {
  /** Public origin of the server (API_PUBLIC_URL); null when it is not configured. */
  apiUrl: string | null;
  mcpUrl: string | null;
  oauthMetadataUrl: string | null;
  domains: string[];
};

/** An AI application a user connected through OAuth. */
export type OAuthGrant = {
  id: number;
  clientId: string;
  clientName: string;
  userEmail: string;
  /** OAuth scope identifiers, e.g. `contacts:read`. */
  scopes: string[];
  createdAt: string;
  lastUsedAt: string | null;
};

export type LogEntry = {
  id: number;
  at: string;
  actor: string | null;
  /** Null for an OAuth client action. */
  keyId: number | null;
  /** Name of the OAuth client behind the action, when there is one. */
  client: string | null;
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
    async grants(): Promise<OAuthGrant[]> {
      return (await client.request<OAuthGrant[]>("/api/oauth/grants")).data;
    },
    async revokeGrant(id: number): Promise<void> {
      await client.request(`/api/oauth/grants/${id}`, { method: "DELETE" });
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
