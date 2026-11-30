import { createContext, useContext } from "react";
import { createHttpClient, type FetchLike } from "../providers/http/httpClient";

export type AdminDomain = {
  id: string;
  name: string;
  description: string | null;
  enabled: boolean;
  aliases: string[];
  createdAt: string;
};

export type DkimKey = {
  id: string;
  domainId: string;
  selector: string;
  algorithm: string;
  stage: string;
  createdAt: string;
  dnsRecord: {
    name: string;
    type: "TXT";
    value: string;
    text: string;
  } | null;
};

/** The `/api/admin/*` routes of the CRM server (super-admin only, enforced there). */
export const createAdminApi = ({
  baseUrl = "",
  fetchImpl,
}: { baseUrl?: string; fetchImpl?: FetchLike } = {}) => {
  const http = createHttpClient({ baseUrl, fetchImpl });
  const call = async <T>(
    path: string,
    init?: Parameters<typeof http.request>[1],
  ): Promise<T> => (await http.request<T>(`/api/admin${path}`, init)).data;
  return {
    listDomains: () => call<AdminDomain[]>("/domains"),
    createDomain: (json: { name: string; description?: string }) =>
      call<AdminDomain>("/domains", { method: "POST", json }),
    updateDomain: (
      id: string,
      json: { description?: string | null; enabled?: boolean },
    ) =>
      call<AdminDomain>(`/domains/${encodeURIComponent(id)}`, {
        method: "PATCH",
        json,
      }),
    deleteDomain: (id: string) =>
      call<null>(`/domains/${encodeURIComponent(id)}`, { method: "DELETE" }),
    listDkim: (domainId: string) =>
      call<DkimKey[]>(`/domains/${encodeURIComponent(domainId)}/dkim`),
    createDkim: (
      domainId: string,
      json: { algorithm: "rsa" | "ed25519"; selector?: string },
    ) =>
      call<DkimKey>(`/domains/${encodeURIComponent(domainId)}/dkim`, {
        method: "POST",
        json,
      }),
    deleteDkim: (domainId: string, keyId: string) =>
      call<null>(
        `/domains/${encodeURIComponent(domainId)}/dkim/${encodeURIComponent(keyId)}`,
        { method: "DELETE" },
      ),
  };
};

export type AdminApi = ReturnType<typeof createAdminApi>;

export const AdminApiContext = createContext<AdminApi | undefined>(undefined);
const defaultApi = createAdminApi();

export const useAdminApi = (): AdminApi =>
  useContext(AdminApiContext) ?? defaultApi;
