import { useQuery } from "@tanstack/react-query";
import { createMailApi, type MailAccount } from "./mailApi";

const api = createMailApi();

/**
 * The mailbox opened first: the signed-in user's own, matched by e-mail
 * address. The server lists every user for the super-admin, sorted by
 * address, so the first entry is not necessarily theirs. Without a match
 * (identity unknown) the first entry stays the fallback.
 */
export const ownAccountId = (
  accounts: MailAccount[] | undefined,
  email: unknown,
): string | null => {
  if (!accounts || accounts.length === 0) return null;
  const wanted =
    typeof email === "string" ? email.trim().toLowerCase() : undefined;
  const own = wanted
    ? accounts.find((a) => a.email.trim().toLowerCase() === wanted)
    : undefined;
  return (own ?? accounts[0]).accountId;
};

/** Mailbox accounts the signed-in user may open. */
export const useMailAccounts = (): {
  accounts: MailAccount[];
  isPending: boolean;
} => {
  const { data, isPending } = useQuery({
    queryKey: ["mail", "accounts"],
    queryFn: () => api.listAccounts(),
  });
  return { accounts: data ?? [], isPending };
};
