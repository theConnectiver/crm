import { useQuery } from "@tanstack/react-query";
import {
  createComposeApi,
  type ComposeApi,
  type ComposeLimits,
  type Identity,
} from "../compose/composeApi";

const defaultApi = createComposeApi();

/** The addresses this mailbox may send from, and the composer limits (both from the server). */
export const useIdentities = (
  accountId: string,
  api: ComposeApi = defaultApi,
): {
  identities: Identity[];
  limits: ComposeLimits | undefined;
  isPending: boolean;
  isError: boolean;
} => {
  const { data, isPending, isError } = useQuery({
    queryKey: ["mail", accountId, "identities"],
    queryFn: () => api.identities(accountId),
  });
  return {
    identities: data?.identities ?? [],
    limits: data?.limits,
    isPending,
    isError,
  };
};
