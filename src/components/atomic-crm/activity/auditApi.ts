import {
  createHttpClient,
  type HttpClient,
} from "../providers/http/httpClient";

export const ACTOR_FILTERS = ["all", "user", "client", "assistant"] as const;
export type ActorFilter = (typeof ACTOR_FILTERS)[number];

export type AuditItem = {
  id: number;
  at: string;
  actor: string | null;
  actorKind: "user" | "client" | "assistant" | "system";
  actorLabel: string | null;
  action: "create" | "update" | "delete";
  entity: string;
  recordId: number;
  cause: string | null;
  undoable: boolean;
};

export type AuditPage = { items: AuditItem[]; nextBefore: number | null };

/** Client of `GET /api/audit` and `POST /api/undo/:id` (owner session). */
export const createAuditApi = (client: HttpClient = createHttpClient()) => ({
  async list(actor: ActorFilter, before?: number): Promise<AuditPage> {
    const query = new URLSearchParams({ limit: "30" });
    if (actor !== "all") query.set("actor", actor);
    if (before) query.set("before", String(before));
    return (await client.request<AuditPage>(`/api/audit?${query}`)).data;
  },
  async undo(id: number): Promise<void> {
    await client.request(`/api/undo/${id}`, { method: "POST" });
  },
});

export type AuditApi = ReturnType<typeof createAuditApi>;
