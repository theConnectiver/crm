import { useQuery } from "@tanstack/react-query";
import { createMailApi, type MailAccount } from "./mailApi";

const api = createMailApi();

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
