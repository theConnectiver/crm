import { createContext, useContext } from "react";
import { createHttpClient, type FetchLike } from "../providers/http/httpClient";

// Types mirror the responses of server/src/admin/{spam,spamLists,reports,logs,certificates}.ts.

export type SpamSettings = {
  enabled: boolean;
  scoreSpam: number;
  scoreReject: number;
  scoreDiscard: number;
  greylistForMs: number | null;
  trustContacts: boolean;
  trustReplies: boolean;
};

export type SpamLearning = {
  learnHamFromCard: boolean;
  learnHamFromReply: boolean;
  learnSpamFromRblHits: number;
  learnSpamFromTraps: boolean;
  minHamSamples: number;
  minSpamSamples: number;
  holdSamplesForMs: number;
  reservoirCapacity: number;
  trainIntervalMs: number | null;
  samples: number;
};

export type ListKind = "allow" | "block";
export type Sender = { id: string; address: string };
export type IpEntry = {
  id: string;
  address: string;
  createdAt: string;
  expiresAt: string | null;
  reason: string | null;
};

export type ReportFamily = "dmarc" | "tls";
export type ReportDirection = "received" | "outgoing";
export type ReportSummary = {
  id: string;
  family: ReportFamily;
  direction: ReportDirection;
  organization: string | null;
  reportId: string;
  domain: string | null;
  from: string | null;
  subject: string | null;
  at: string;
  deliverAt: string | null;
  dateRangeStart: string;
  dateRangeEnd: string;
  passed: number;
  failed: number;
};
export type ReportDetail = ReportSummary & {
  records: {
    sourceIp: string | null;
    count: number;
    headerFrom: string;
    envelopeFrom: string;
    disposition: string;
    dkim: string;
    spf: string;
  }[];
  policies: {
    domain: string;
    type: string;
    mxHosts: string[];
    successful: number;
    failed: number;
    failureDetails: number;
  }[];
};

export type LogLevel = "error" | "warn" | "info" | "debug" | "trace";
export type LogLine = {
  timestamp: string;
  level: string;
  event: string;
  details: string;
};
export type LogAnswer = {
  lines: LogLine[];
  scanned: number;
  total: number;
  partial: boolean;
};

export type Certificate = {
  id: string;
  issuer: string;
  names: string[];
  notValidBefore: string;
  notValidAfter: string;
  daysLeft: number;
  status: "valid" | "expiring" | "expired" | "not-yet-valid";
};
export type AcmeProvider = {
  id: string;
  description: string;
  directory: string;
  challengeType: string;
  contacts: string[];
  renewBefore: string;
};

export type VitalsSummary = {
  screen: string;
  inp: number | null;
  lcp: number | null;
  cls: number | null;
  samples: number;
};

export type AccountChoice = { id: string; email: string };

const enc = encodeURIComponent;

/** The antispam and system routes of the CRM server (super-admin only, enforced there). */
export const createSystemApi = ({
  baseUrl = "",
  fetchImpl,
}: { baseUrl?: string; fetchImpl?: FetchLike } = {}) => {
  const http = createHttpClient({ baseUrl, fetchImpl });
  const call = async <T>(
    path: string,
    init?: Parameters<typeof http.request>[1],
  ): Promise<T> => (await http.request<T>(`/api/admin${path}`, init)).data;
  return {
    getSettings: () => call<SpamSettings>("/spam/settings"),
    updateSettings: (json: Partial<SpamSettings>) =>
      call<SpamSettings>("/spam/settings", { method: "PATCH", json }),
    getLearning: () => call<SpamLearning>("/spam/learning"),
    updateLearning: (json: Partial<Omit<SpamLearning, "samples">>) =>
      call<SpamLearning>("/spam/learning", { method: "PATCH", json }),

    listAccounts: async (): Promise<AccountChoice[]> =>
      (await call<AccountChoice[]>("/accounts")).map(({ id, email }) => ({
        id,
        email,
      })),
    listSenders: (accountId: string, list: ListKind) =>
      call<Sender[]>(`/spam/accounts/${enc(accountId)}/senders/${list}`),
    addSender: (accountId: string, list: ListKind, address: string) =>
      call<Sender>(`/spam/accounts/${enc(accountId)}/senders/${list}`, {
        method: "POST",
        json: { address },
      }),
    removeSender: (accountId: string, list: ListKind, id: string) =>
      call<null>(
        `/spam/accounts/${enc(accountId)}/senders/${list}/${enc(id)}`,
        {
          method: "DELETE",
        },
      ),
    listIps: (list: ListKind) => call<IpEntry[]>(`/spam/ips/${list}`),
    addIp: (list: ListKind, address: string) =>
      call<IpEntry>(`/spam/ips/${list}`, { method: "POST", json: { address } }),
    removeIp: (list: ListKind, id: string) =>
      call<null>(`/spam/ips/${list}/${enc(id)}`, { method: "DELETE" }),

    listReports: (family: ReportFamily, direction: ReportDirection) =>
      call<{ total: number; items: ReportSummary[] }>(
        `/reports/${family}/${direction}?limit=100`,
      ),
    getReport: (family: ReportFamily, direction: ReportDirection, id: string) =>
      call<ReportDetail>(`/reports/${family}/${direction}/${enc(id)}`),

    listLogs: (filter: { level?: LogLevel; q?: string }) => {
      const params = new URLSearchParams({ limit: "200" });
      if (filter.level) params.set("level", filter.level);
      if (filter.q) params.set("q", filter.q);
      return call<LogAnswer>(`/logs?${params}`);
    },

    listCertificates: () =>
      call<{ certificates: Certificate[]; acmeProviders: AcmeProvider[] }>(
        "/certificates",
      ),

    listVitals: () => call<VitalsSummary[]>("/vitals"),
  };
};

export type SystemApi = ReturnType<typeof createSystemApi>;

export const SystemApiContext = createContext<SystemApi | undefined>(undefined);
const defaultApi = createSystemApi();

export const useSystemApi = (): SystemApi =>
  useContext(SystemApiContext) ?? defaultApi;
