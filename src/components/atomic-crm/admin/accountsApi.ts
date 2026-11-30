import { createContext, useContext } from "react";
import { createHttpClient, type FetchLike } from "../providers/http/httpClient";

export type AdminAccount = {
  id: string;
  name: string;
  email: string;
  description: string | null;
  quotaBytes: number | null;
  usedBytes: number;
  hasPassword: boolean;
  createdAt: string;
  /** False for a Stalwart account that has no CRM user yet. */
  adopted: boolean;
  role: "super-admin" | "user" | null;
  disabled: boolean;
};

export type NewAccount = {
  name: string;
  domainId: string;
  password: string;
  description?: string;
  quotaBytes?: number;
};

/** The `/api/admin/accounts` routes of the CRM server (super-admin only, enforced there). */
export const createAccountsApi = ({
  baseUrl = "",
  fetchImpl,
}: { baseUrl?: string; fetchImpl?: FetchLike } = {}) => {
  const http = createHttpClient({ baseUrl, fetchImpl });
  const call = async <T>(
    path: string,
    init?: Parameters<typeof http.request>[1],
  ): Promise<T> =>
    (await http.request<T>(`/api/admin/accounts${path}`, init)).data;
  const one = (id: string) => `/${encodeURIComponent(id)}`;
  return {
    list: () => call<AdminAccount[]>(""),
    create: (json: NewAccount) =>
      call<AdminAccount>("", { method: "POST", json }),
    adopt: (accountIds?: string[]) =>
      call<{ adopted: AdminAccount[]; alreadyAdopted: string[] }>("/adopt", {
        method: "POST",
        json: accountIds ? { accountIds } : {},
      }),
    update: (
      id: string,
      json: {
        description?: string | null;
        quotaBytes?: number | null;
        disabled?: boolean;
      },
    ) => call<AdminAccount>(one(id), { method: "PATCH", json }),
    setPassword: (id: string, password: string) =>
      call<null>(`${one(id)}/password`, { method: "POST", json: { password } }),
    remove: (id: string) => call<null>(one(id), { method: "DELETE" }),
  };
};

export type AccountsApi = ReturnType<typeof createAccountsApi>;

export const AccountsApiContext = createContext<AccountsApi | undefined>(
  undefined,
);
const defaultApi = createAccountsApi();

export const useAccountsApi = (): AccountsApi =>
  useContext(AccountsApiContext) ?? defaultApi;
