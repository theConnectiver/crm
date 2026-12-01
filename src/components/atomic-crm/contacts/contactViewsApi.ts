import { createContext, useContext } from "react";
import { createHttpClient } from "../providers/http/httpClient";
import { sanitizeColumns, type ContactGridView, viewBody } from "./contactGrid";
import type { GridState } from "./contactGrid";

// Saved views of the contact grid, on the server routes /api/meta/views
// (view_defs). The views are shared by every user of the CRM.

export interface ContactViewsApi {
  list: () => Promise<ContactGridView[]>;
  create: (name: string, state: GridState) => Promise<ContactGridView>;
  remove: (id: number) => Promise<void>;
}

export const createContactViewsApi = (
  http = createHttpClient(),
): ContactViewsApi => ({
  async list() {
    const { data } =
      await http.request<(ContactGridView & { entity: string })[]>(
        "/api/meta/views",
      );
    return data
      .filter((view) => view.entity === "contacts")
      .map((view) => ({
        ...view,
        columns: view.columns ? sanitizeColumns(view.columns) : null,
      }));
  },
  async create(name, state) {
    const { data } = await http.request<ContactGridView>("/api/meta/views", {
      method: "POST",
      json: viewBody(name, state),
    });
    return data;
  },
  async remove(id) {
    await http.request(`/api/meta/views/${id}`, { method: "DELETE" });
  },
});

export const ContactViewsApiContext = createContext<ContactViewsApi | null>(
  null,
);

let defaultApi: ContactViewsApi | undefined;
export const useContactViewsApi = (): ContactViewsApi =>
  useContext(ContactViewsApiContext) ??
  (defaultApi ??= createContactViewsApi());
