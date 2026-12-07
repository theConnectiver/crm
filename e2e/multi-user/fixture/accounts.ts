// The accounts of the multi-user suite. Shared by the Stalwart fixture
// and the specs, so a seed and its expectation cannot drift apart.
// Ids and addresses follow the server's own fixtures (acc-a, a@example.test).

export type E2eAccount = {
  key: "root" | "a" | "b" | "c";
  /** Stalwart account id, also `users.stalwart_account_id` once adopted. */
  id: string;
  /** Local part of the name in Stalwart. */
  name: string;
  email: string;
  role: "super-admin" | "user";
};

export const ACCOUNTS: readonly E2eAccount[] = [
  {
    key: "root",
    id: "acc-root",
    name: "root",
    email: "root@example.test",
    role: "super-admin",
  },
  {
    key: "a",
    id: "acc-a",
    name: "a",
    email: "a@example.test",
    role: "user",
  },
  {
    key: "b",
    id: "acc-b",
    name: "b",
    email: "b@example.test",
    role: "user",
  },
  // Reserved for the access-denied spec: its own sign-in budget (10 per
  // account in 15 minutes), so the other specs cannot exhaust it.
  {
    key: "c",
    id: "acc-c",
    name: "c",
    email: "c@example.test",
    role: "user",
  },
];

// Throwaway values for the disposable test stack only: nothing here opens a
// real system. CI and the local run can override both through the environment.
export const DEFAULT_PASSWORD = "e2e-throwaway-password-0123";
export const DEFAULT_ADMIN_KEY = "e2e-throwaway-admin-key-0123456789";
export const DEFAULT_SERVICE_TOKEN = "e2e-throwaway-service-token-0123456789";
