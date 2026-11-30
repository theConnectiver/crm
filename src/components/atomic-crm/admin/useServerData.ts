import { useQueries, useQuery } from "@tanstack/react-query";

import { useAccountsApi } from "./accountsApi";
import { useAdminApi } from "./adminApi";
import { useServerApi, type AliasView } from "./serverApi";

export const KEYS = {
  accounts: ["admin", "accounts"],
  domains: ["admin", "domains"],
  groups: ["admin", "groups"],
  lists: ["admin", "lists"],
  aliases: ["admin", "aliases"],
  queue: ["admin", "queue"],
  todo: ["admin", "todo"],
} as const;

export type OwnedAlias = AliasView & {
  ownerId: string;
  ownerEmail: string;
};

/** Every alias of every account (one call per account: the server keeps them inside each account). */
export const useAllAliases = () => {
  const accountsApi = useAccountsApi();
  const api = useServerApi();
  const accounts = useQuery({
    queryKey: KEYS.accounts,
    queryFn: accountsApi.list,
  });
  const perAccount = useQueries({
    queries: (accounts.data ?? []).map((account) => ({
      queryKey: [...KEYS.aliases, account.id],
      queryFn: () => api.accountAliases(account.id),
    })),
  });
  const aliases: OwnedAlias[] = (accounts.data ?? []).flatMap((account, i) =>
    (perAccount[i]?.data ?? []).map((alias) => ({
      ...alias,
      ownerId: account.id,
      ownerEmail: account.email,
    })),
  );
  return {
    accounts: accounts.data,
    aliases,
    error: accounts.error ?? perAccount.find((q) => q.error)?.error,
  };
};

export const useDomains = () => {
  const api = useAdminApi();
  return useQuery({ queryKey: KEYS.domains, queryFn: api.listDomains });
};
