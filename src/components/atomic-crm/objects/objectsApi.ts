import {
  createHttpClient,
  type HttpClient,
} from "../providers/http/httpClient";

export const FIELD_TYPES = [
  "text",
  "number",
  "date",
  "choice",
  "link",
] as const;
export type FieldType = (typeof FIELD_TYPES)[number];
export const LINK_TARGETS = ["contact", "company", "deal"] as const;
export type LinkTarget = (typeof LINK_TARGETS)[number];

export type ObjectField = {
  key: string;
  label: string;
  type: FieldType;
  required: boolean;
  options: string[] | null;
  target: LinkTarget | null;
};
export type CustomObject = {
  id: number;
  key: string;
  label: string;
  label_plural: string;
  fields: ObjectField[];
  record_count: number;
};
export type ObjectInput = {
  key: string;
  label: string;
  label_plural: string;
  fields: ObjectField[];
};
export type CustomRecord = {
  id: number;
  object_key: string;
  owner_id: number | null;
  title: string;
  data: Record<string, unknown>;
  created_at: string;
  updated_at: string;
};

/** Client of `/api/objects`: definitions and the records of each object. */
export const createObjectsApi = (client: HttpClient = createHttpClient()) => {
  const call = async <T>(
    path: string,
    method = "GET",
    json?: unknown,
  ): Promise<T> =>
    (await client.request<T>(path, { method, ...(json ? { json } : {}) })).data;
  const records = (key: string) =>
    `/api/objects/${encodeURIComponent(key)}/records`;
  return {
    list: () => call<CustomObject[]>("/api/objects"),
    create: (input: ObjectInput) =>
      call<CustomObject>("/api/objects", "POST", input),
    update: (key: string, patch: Partial<Omit<ObjectInput, "key">>) =>
      call<CustomObject>(
        `/api/objects/${encodeURIComponent(key)}`,
        "PATCH",
        patch,
      ),
    remove: (key: string) =>
      call<CustomObject>(
        `/api/objects/${encodeURIComponent(key)}?confirm=true`,
        "DELETE",
      ),
    records: (key: string, q = "") =>
      call<{ total: number; items: CustomRecord[] }>(
        `${records(key)}?limit=200${q ? `&q=${encodeURIComponent(q)}` : ""}`,
      ),
    record: (key: string, id: number) =>
      call<CustomRecord>(`${records(key)}/${id}`),
    createRecord: (key: string, data: Record<string, unknown>) =>
      call<CustomRecord>(records(key), "POST", { data }),
    updateRecord: (key: string, id: number, data: Record<string, unknown>) =>
      call<CustomRecord>(`${records(key)}/${id}`, "PATCH", { data }),
    removeRecord: (key: string, id: number) =>
      call<CustomRecord>(`${records(key)}/${id}`, "DELETE"),
  };
};
export type ObjectsApi = ReturnType<typeof createObjectsApi>;

export const LINK_ROUTES: Record<LinkTarget, string> = {
  contact: "contacts",
  company: "companies",
  deal: "deals",
};
