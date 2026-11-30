import {
  createHttpClient,
  type HttpClient,
} from "../../providers/http/httpClient";

export type FeedStatus = {
  active: boolean;
  createdAt: string | null;
  lastUsedAt: string | null;
};

/** The create answer: the only place the secret path ever appears. */
export type NewFeed = { path: string; createdAt: string };

export type FeedAccount = { accountId: string };

const base = (accountId: string) =>
  `/api/calendar/accounts/${encodeURIComponent(accountId)}/ics-feed`;

/** Client of the ICS feed routes. The server keeps only a hash of the token. */
export const createIcsFeedApi = (client: HttpClient = createHttpClient()) => ({
  /** The user's own calendar account (the super-admin is listed with the others). */
  async account(): Promise<FeedAccount> {
    const { data: me } = await client.request<{ email: string }>(
      "/auth/session",
    );
    const { data: accounts } = await client.request<
      { accountId: string; email: string }[]
    >("/api/calendar/accounts");
    const own = accounts.find((a) => a.email === me.email);
    if (!own) throw new Error("No calendar account");
    return { accountId: own.accountId };
  },
  async status(accountId: string): Promise<FeedStatus> {
    return (await client.request<FeedStatus>(base(accountId))).data;
  },
  async create(accountId: string): Promise<NewFeed> {
    return (await client.request<NewFeed>(base(accountId), { method: "POST" }))
      .data;
  },
  async revoke(accountId: string): Promise<void> {
    await client.request(base(accountId), { method: "DELETE" });
  },
});

export type IcsFeedApi = ReturnType<typeof createIcsFeedApi>;
