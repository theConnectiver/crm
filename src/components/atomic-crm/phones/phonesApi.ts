import {
  createHttpClient,
  type HttpClient,
} from "../providers/http/httpClient";

export type Device = {
  id: string;
  description: string;
  createdAt: string | null;
  expiresAt: string | null;
};

/** The create answer: the only place the secret ever appears. */
export type NewDevice = Device & { secret: string };

export type PhoneAccount = { accountId: string; email: string };

const base = (accountId: string) =>
  `/api/phones/app-passwords/${encodeURIComponent(accountId)}`;

/** Client of the app password routes. The CRM stores no secret; Stalwart does. */
export const createPhonesApi = (client: HttpClient = createHttpClient()) => ({
  async account(): Promise<PhoneAccount> {
    const { data } = await client.request<PhoneAccount>("/api/phones/account");
    return data;
  },
  async list(accountId: string): Promise<Device[]> {
    const { data } = await client.request<Device[]>(base(accountId));
    return data;
  },
  async create(accountId: string, description: string): Promise<NewDevice> {
    const { data } = await client.request<NewDevice>(base(accountId), {
      method: "POST",
      json: { description },
    });
    return data;
  },
  async revoke(accountId: string, passwordId: string): Promise<void> {
    await client.request(
      `${base(accountId)}/${encodeURIComponent(passwordId)}`,
      {
        method: "DELETE",
      },
    );
  },
});

export type PhonesApi = ReturnType<typeof createPhonesApi>;
