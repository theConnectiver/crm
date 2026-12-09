import {
  createHttpClient,
  type HttpClient,
} from "../providers/http/httpClient";

export type ApprovalStatus =
  "pending" | "approved" | "rejected" | "expired" | "executed" | "failed";

/** An action an AI client asked for and the server holds until a person decides. */
export type PendingAction = {
  id: number;
  createdAt: string;
  /** `oauth:<grantId>` or `token:<keyId>`. */
  requester: string;
  method: string;
  url: string;
  body: unknown;
  /** What the action does, in French. */
  summary: string;
  /** Snapshot of the records a delete or merge concerns. */
  preview: unknown;
  status: ApprovalStatus;
  decidedBy: string | null;
  decidedAt: string | null;
  resultStatus: number | null;
  expiresAt: string;
  /** Risk label of the action type; the list groups by it. */
  risk: "high" | "medium";
};

const LIST_LIMIT = 200;

/** Client of the `/api/approvals` routes (session). */
export const createApprovalsApi = (
  client: HttpClient = createHttpClient(),
) => ({
  async list(status?: ApprovalStatus): Promise<PendingAction[]> {
    const query = status ? `status=${status}&` : "";
    return (
      await client.request<PendingAction[]>(
        `/api/approvals?${query}limit=${LIST_LIMIT}`,
      )
    ).data;
  },
  async approve(id: number): Promise<PendingAction> {
    return (
      await client.request<PendingAction>(`/api/approvals/${id}/approve`, {
        method: "POST",
      })
    ).data;
  },
  async reject(id: number): Promise<PendingAction> {
    return (
      await client.request<PendingAction>(`/api/approvals/${id}/reject`, {
        method: "POST",
      })
    ).data;
  },
});

export type ApprovalsApi = ReturnType<typeof createApprovalsApi>;
