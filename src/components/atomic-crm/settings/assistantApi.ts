import {
  createHttpClient,
  type HttpClient,
} from "../providers/http/httpClient";

/** Scopes an assistant may be given; mail is not on the list. Mirrors the server. */
export const ASSISTANT_SCOPES = [
  "contacts:read",
  "contacts:write",
  "companies:read",
  "companies:write",
  "deals:read",
  "deals:write",
  "tasks:read",
  "tasks:write",
  "notes:read",
  "notes:write",
  "tags:read",
  "tags:write",
  "calendar:read",
  "calendar:write",
] as const;
export type AssistantScope = (typeof ASSISTANT_SCOPES)[number];

export type AssistantConfig = {
  endpointUrl: string | null;
  /** The key is never returned: only whether one is stored. */
  keySet: boolean;
  allowedScopes: AssistantScope[];
  enabled: boolean;
  updatedAt: number;
};

export type AssistantConfigInput = {
  endpointUrl: string | null;
  /** Omitted keeps the stored key. */
  apiKey?: string;
  clearKey?: boolean;
  allowedScopes: AssistantScope[];
  enabled: boolean;
};

export type AssistantTestResult = { ok: boolean; error: string | null };

/** Client of `/api/admin/assistant-config` (super-admin session only). */
export const createAssistantApi = (client: HttpClient = createHttpClient()) => {
  const url = "/api/admin/assistant-config";
  return {
    async get(): Promise<AssistantConfig> {
      return (await client.request<AssistantConfig>(url)).data;
    },
    async save(json: AssistantConfigInput): Promise<AssistantConfig> {
      return (
        await client.request<AssistantConfig>(url, { method: "PUT", json })
      ).data;
    },
    async test(): Promise<AssistantTestResult> {
      return (
        await client.request<AssistantTestResult>(`${url}/test`, {
          method: "POST",
        })
      ).data;
    },
  };
};
export type AssistantApi = ReturnType<typeof createAssistantApi>;
