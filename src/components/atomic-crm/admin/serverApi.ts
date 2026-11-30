import { createContext, useContext } from "react";
import { createHttpClient, type FetchLike } from "../providers/http/httpClient";

export type DnsKind =
  "mx" | "spf" | "dkim" | "dmarc" | "mta-sts" | "tls-rpt" | "other";

export type DnsRecord = {
  kind: DnsKind;
  name: string;
  type: string;
  ttl: number | null;
  value: string;
  text: string;
};
export type DnsView = {
  domainId: string;
  domain: string;
  records: DnsRecord[];
};

export type CheckStatus = "ok" | "missing" | "different" | "error";
export type DnsCheck = {
  domainId: string;
  domain: string;
  checkedAt: string;
  ok: boolean;
  results: {
    kind: DnsKind;
    name: string;
    type: string;
    expected: string;
    status: CheckStatus;
    found: string[];
  }[];
};

export type TodoItem = {
  kind:
    | "domain-without-dkim"
    | "domain-without-mx"
    | "queue-failed"
    | "queue-stuck";
  severity: "warning" | "error";
  subjectId: string;
  label: string;
  detail: string;
};

export type AliasView = {
  key: string;
  name: string;
  domainId: string;
  address: string | null;
  enabled: boolean;
  description: string | null;
};
export type GroupView = {
  id: string;
  name: string;
  emailAddress: string;
  description: string | null;
  domainId: string;
  createdAt: string;
  aliases: AliasView[];
  members: { id: string; name: string; emailAddress: string }[];
};
export type ListView = {
  id: string;
  name: string;
  emailAddress: string;
  description: string | null;
  domainId: string;
  recipients: string[];
};

export type QueueState = "scheduled" | "failing" | "failed";
export type QueueItem = {
  id: string;
  returnPath: string;
  size: number;
  createdAt: string;
  nextRetry: string | null;
  priority: number;
  state: QueueState;
  recipients: {
    address: string;
    status: string;
    queueName: string;
    retryCount: number;
    retryDue: string;
    error: {
      type: string;
      code: number | null;
      enhanced: string | null;
      host: string | null;
      message: string | null;
    } | null;
  }[];
};
export type QueuePage = { items: QueueItem[]; total: number; partial: boolean };

/**
 * The server routes behind the Serveur screen (SV-Server): DNS records and
 * their check, the "to do" list, aliases, groups, mailing lists and the
 * outgoing queue. Super-admin only, enforced by the server.
 */
export const createServerApi = ({
  baseUrl = "",
  fetchImpl,
}: { baseUrl?: string; fetchImpl?: FetchLike } = {}) => {
  const http = createHttpClient({ baseUrl, fetchImpl });
  const call = async <T>(
    path: string,
    init?: Parameters<typeof http.request>[1],
  ): Promise<T> => (await http.request<T>(`/api/admin${path}`, init)).data;
  const id = encodeURIComponent;
  return {
    dns: (domainId: string) => call<DnsView>(`/domains/${id(domainId)}/dns`),
    checkDns: (domainId: string) =>
      call<DnsCheck>(`/domains/${id(domainId)}/dns/check`),
    todo: () => call<{ items: TodoItem[]; partial: boolean }>("/todo"),

    accountAliases: (accountId: string) =>
      call<AliasView[]>(`/accounts/${id(accountId)}/aliases`),
    addAlias: (
      ownerId: string,
      json: { name: string; domainId: string; description?: string | null },
    ) =>
      call<AliasView>(`/accounts/${id(ownerId)}/aliases`, {
        method: "POST",
        json,
      }),
    setAliasEnabled: (ownerId: string, key: string, enabled: boolean) =>
      call<AliasView>(`/accounts/${id(ownerId)}/aliases/${id(key)}`, {
        method: "PATCH",
        json: { enabled },
      }),
    deleteAlias: (ownerId: string, key: string) =>
      call<null>(`/accounts/${id(ownerId)}/aliases/${id(key)}`, {
        method: "DELETE",
      }),

    groups: () => call<GroupView[]>("/groups"),
    createGroup: (json: {
      name: string;
      domainId: string;
      description?: string | null;
    }) => call<GroupView>("/groups", { method: "POST", json }),
    addGroupMember: (groupId: string, accountId: string) =>
      call<GroupView>(`/groups/${id(groupId)}/members`, {
        method: "POST",
        json: { accountId },
      }),
    removeGroupMember: (groupId: string, accountId: string) =>
      call<GroupView>(`/groups/${id(groupId)}/members/${id(accountId)}`, {
        method: "DELETE",
      }),
    deleteGroup: (groupId: string) =>
      call<null>(`/groups/${id(groupId)}`, { method: "DELETE" }),

    lists: () => call<ListView[]>("/lists"),
    createList: (json: {
      name: string;
      domainId: string;
      recipients?: string[];
    }) => call<ListView>("/lists", { method: "POST", json }),
    addRecipient: (listId: string, address: string) =>
      call<ListView>(`/lists/${id(listId)}/recipients`, {
        method: "POST",
        json: { address },
      }),
    removeRecipient: (listId: string, address: string) =>
      call<ListView>(`/lists/${id(listId)}/recipients/${id(address)}`, {
        method: "DELETE",
      }),
    deleteList: (listId: string) =>
      call<null>(`/lists/${id(listId)}`, { method: "DELETE" }),

    queue: (params: { state?: QueueState; q?: string } = {}) => {
      const query = new URLSearchParams();
      if (params.state) query.set("state", params.state);
      if (params.q) query.set("q", params.q);
      const suffix = query.size > 0 ? `?${query}` : "";
      return call<QueuePage>(`/queue${suffix}`);
    },
    /** Moves the next attempt to now; Stalwart has no "send immediately". */
    advanceQueueRetry: (messageId: string) =>
      call<QueueItem>(`/queue/${id(messageId)}/retry`, { method: "POST" }),
    deleteQueued: (messageId: string) =>
      call<null>(`/queue/${id(messageId)}`, { method: "DELETE" }),
  };
};

export type ServerApi = ReturnType<typeof createServerApi>;

export const ServerApiContext = createContext<ServerApi | undefined>(undefined);
const defaultApi = createServerApi();

export const useServerApi = (): ServerApi =>
  useContext(ServerApiContext) ?? defaultApi;
