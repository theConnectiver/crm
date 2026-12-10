import {
  createHttpClient,
  type HttpClient,
} from "../providers/http/httpClient";

export type StepKind = "task" | "mail_draft";
export type SequenceStep = {
  dayOffset: number;
  kind: StepKind;
  text: string;
  draft: string | null;
};
export type Sequence = { id: number; name: string; steps: SequenceStep[] };
export type SequenceInput = {
  name: string;
  steps: (Omit<SequenceStep, "draft"> & { draft?: string | null })[];
};
export type Enrollment = {
  id: number;
  sequenceId: number;
  sequenceName: string;
  contactId: number;
  dealId: number | null;
  status: "active" | "stopped" | "completed";
  startedAt: number;
  /** Epoch ms of the next step, null when nothing is left. */
  nextStepAt: number | null;
};
export type EnrollTarget = { contactId: number } | { dealId: number };

/** Client of `/api/sequences`. */
export const createSequencesApi = (
  client: HttpClient = createHttpClient(),
) => ({
  async list(): Promise<Sequence[]> {
    return (await client.request<Sequence[]>("/api/sequences")).data;
  },
  async create(input: SequenceInput): Promise<Sequence> {
    return (
      await client.request<Sequence>("/api/sequences", {
        method: "POST",
        json: input,
      })
    ).data;
  },
  async update(id: number, input: SequenceInput): Promise<Sequence> {
    return (
      await client.request<Sequence>(`/api/sequences/${id}`, {
        method: "PATCH",
        json: input,
      })
    ).data;
  },
  async remove(id: number): Promise<void> {
    await client.request(`/api/sequences/${id}`, { method: "DELETE" });
  },
  async enrollments(target: EnrollTarget): Promise<Enrollment[]> {
    const query =
      "contactId" in target
        ? `contactId=${target.contactId}`
        : `dealId=${target.dealId}`;
    return (
      await client.request<Enrollment[]>(`/api/sequences/enrollments?${query}`)
    ).data;
  },
  async enroll(sequenceId: number, target: EnrollTarget): Promise<Enrollment> {
    return (
      await client.request<Enrollment>(`/api/sequences/${sequenceId}/enroll`, {
        method: "POST",
        json: target,
      })
    ).data;
  },
  async unenroll(id: number): Promise<void> {
    await client.request(`/api/sequences/enrollments/${id}`, {
      method: "DELETE",
    });
  },
});
export type SequencesApi = ReturnType<typeof createSequencesApi>;
