import {
  createHttpClient,
  type HttpClient,
} from "../providers/http/httpClient";

export type SettingsAccount = { accountId: string; email: string };
export type SettingsIdentity = {
  id: string;
  name: string;
  email: string;
  signatureHtml: string;
};
export type AutoReply = {
  isEnabled: boolean;
  fromDate: string | null;
  toDate: string | null;
  subject: string | null;
  textBody: string | null;
};
export type Filter = { id: string; name: string; isActive: boolean };
export type FilterDetail = Filter & { content: string };
export type FilterInput = { name: string; content: string };
export type CrmSession = {
  id: string;
  createdAt: number;
  lastSeenAt: number;
  current: boolean;
  /** Operating system or device ("Windows", "iPhone"), null when unknown. */
  device: string | null;
  /** Browser ("Chrome", "Safari"), null when unknown. */
  browser: string | null;
};
export type PushPrefs = {
  mail: boolean;
  invitation: boolean;
  reminder: boolean;
  overdue: boolean;
};
export type IntakePrefs = {
  autoInvitations: boolean;
  autoAppointments: boolean;
};
/** What the browser hands back for a push subscription (the fields the server stores). */
export type PushSubscriptionInput = {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  label?: string;
};
export type SettingsMailbox = { id: string; name: string };

const mail = (accountId: string) =>
  `/api/mail/accounts/${encodeURIComponent(accountId)}`;
const own = (accountId: string) =>
  `/api/settings/accounts/${encodeURIComponent(accountId)}`;

/** Client of the settings routes. Every route acts on the signed-in user's own mailbox and sessions. */
export const createSettingsApi = (client: HttpClient = createHttpClient()) => {
  const call = async <T>(
    path: string,
    init?: Parameters<HttpClient["request"]>[1],
  ) => (await client.request<T>(path, init)).data;

  return {
    accounts: () => call<SettingsAccount[]>("/api/mail/accounts"),
    identities: async (accountId: string) =>
      (
        await call<{ identities: SettingsIdentity[] }>(
          `${mail(accountId)}/identities`,
        )
      ).identities,
    mailboxes: async (accountId: string) =>
      (await call<SettingsMailbox[]>(`${mail(accountId)}/mailboxes`)).map(
        ({ id, name }) => ({ id, name }),
      ),

    saveSignature: (accountId: string, identityId: string, html: string) =>
      call<{ signatureHtml: string }>(
        `${own(accountId)}/identities/${encodeURIComponent(identityId)}/signature`,
        { method: "PUT", json: { html } },
      ),

    autoReply: (accountId: string) =>
      call<AutoReply>(`${own(accountId)}/auto-reply`),
    saveAutoReply: (accountId: string, value: AutoReply) =>
      call<AutoReply>(`${own(accountId)}/auto-reply`, {
        method: "PUT",
        json: value,
      }),

    filters: async (accountId: string) =>
      (await call<{ filters: Filter[] }>(`${own(accountId)}/filters`)).filters,
    filter: (accountId: string, id: string) =>
      call<FilterDetail>(`${own(accountId)}/filters/${encodeURIComponent(id)}`),
    createFilter: (
      accountId: string,
      input: FilterInput & { isActive: boolean },
    ) =>
      call<Filter>(`${own(accountId)}/filters`, {
        method: "POST",
        json: input,
      }),
    updateFilter: (accountId: string, id: string, input: FilterInput) =>
      call<Filter>(`${own(accountId)}/filters/${encodeURIComponent(id)}`, {
        method: "PUT",
        json: input,
      }),
    setFilterActive: (accountId: string, id: string, isActive: boolean) =>
      call<Filter>(`${own(accountId)}/filters/${encodeURIComponent(id)}`, {
        method: "PATCH",
        json: { isActive },
      }),
    deleteFilter: async (accountId: string, id: string) => {
      await call(`${own(accountId)}/filters/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
    },

    pushPublicKey: async () =>
      (await call<{ publicKey: string }>("/api/push/public-key")).publicKey,
    subscribePush: async (input: PushSubscriptionInput) => {
      await call("/api/push/subscriptions", { method: "POST", json: input });
    },
    unsubscribePush: async (endpoint: string) => {
      await call("/api/push/subscriptions", {
        method: "DELETE",
        json: { endpoint },
      });
    },
    /** SHA-256 hex of each registered device endpoint (the server never lists endpoints). */
    pushDeviceHashes: async () =>
      (
        await call<{ subscriptions: { endpointHash: string }[] }>(
          "/api/push/subscriptions",
        )
      ).subscriptions.map((device) => device.endpointHash),
    pushPrefs: () => call<PushPrefs>("/api/push/prefs"),
    savePushPrefs: (prefs: PushPrefs) =>
      call<PushPrefs>("/api/push/prefs", { method: "PUT", json: prefs }),
    testPush: () =>
      call<{ sent: number; failed: number }>("/api/push/test", {
        method: "POST",
        json: {},
      }),

    intakePrefs: () => call<IntakePrefs>("/api/intake/prefs"),
    saveIntakePrefs: (prefs: IntakePrefs) =>
      call<IntakePrefs>("/api/intake/prefs", { method: "PUT", json: prefs }),

    sessions: async () =>
      (await call<{ sessions: CrmSession[] }>("/api/settings/sessions"))
        .sessions,
    /** Kill switch: ends every connected application and API key of the caller. */
    revokeAllAccess: () =>
      call<{ grants: number; keys: number }>("/api/users/me/revoke-access", {
        method: "POST",
      }),
    closeSession: async (id: string) => {
      await call(`/api/settings/sessions/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
    },
  };
};

export type SettingsApi = ReturnType<typeof createSettingsApi>;
