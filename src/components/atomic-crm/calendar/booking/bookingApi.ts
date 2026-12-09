import {
  createHttpClient,
  type HttpClient,
} from "../../providers/http/httpClient";

export type BookingLinkStatus = {
  active: boolean;
  title: string | null;
  durationMinutes: number | null;
  createdAt: string | null;
};

/** The create answer: the only place the secret path ever appears. */
export type NewBookingLink = { path: string; createdAt: string };

const base = (accountId: string) =>
  `/api/calendar/accounts/${encodeURIComponent(accountId)}/booking-link`;

/** Client of the owner's booking-link routes. The server keeps only a hash of the token. */
export const createBookingLinkApi = (
  client: HttpClient = createHttpClient(),
) => ({
  async account(): Promise<{ accountId: string }> {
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
  async status(accountId: string): Promise<BookingLinkStatus> {
    return (await client.request<BookingLinkStatus>(base(accountId))).data;
  },
  async create(
    accountId: string,
    settings: { title: string; durationMinutes: number },
  ): Promise<NewBookingLink> {
    return (
      await client.request<NewBookingLink>(base(accountId), {
        method: "POST",
        json: settings,
      })
    ).data;
  },
  async revoke(accountId: string): Promise<void> {
    await client.request(base(accountId), { method: "DELETE" });
  },
});

export type BookingLinkApi = ReturnType<typeof createBookingLinkApi>;

export type Slot = { start: string; end: string };
export type PublicBooking = {
  title: string;
  durationMinutes: number;
  timeZone: string;
  slots: Slot[];
};

/** Thrown with the HTTP status so the page can tell "taken" from "gone". */
export class BookingError extends Error {
  constructor(readonly status: number) {
    super(`Booking request failed (${status})`);
  }
}

/** The visitor's calls: no cookie, no session, the token in the URL is the credential. */
export const createPublicBookingApi = (fetcher: typeof fetch = fetch) => {
  const call = async <T>(path: string, init?: RequestInit): Promise<T> => {
    const res = await fetcher(path, {
      credentials: "omit",
      headers: { "content-type": "application/json" },
      ...init,
    });
    if (!res.ok) throw new BookingError(res.status);
    return (await res.json()) as T;
  };
  const url = (token: string) => `/api/booking/${encodeURIComponent(token)}`;
  return {
    slots: (token: string) => call<PublicBooking>(url(token)),
    book: (
      token: string,
      visitor: { start: string; name: string; email: string },
    ) =>
      call<Slot>(`${url(token)}/book`, {
        method: "POST",
        body: JSON.stringify(visitor),
      }),
  };
};

export type PublicBookingApi = ReturnType<typeof createPublicBookingApi>;
