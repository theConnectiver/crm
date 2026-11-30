import { useGetIdentity } from "ra-core";

import { useUsers } from "../ownership/useOwnership";

/**
 * Whether the signed-in user is the super-admin. It only decides what the
 * menu shows: the server refuses every `/api/admin/*` call from anyone else (403).
 */
export const useAdminAccess = (): "pending" | "granted" | "denied" => {
  const { identity, isPending: identityPending } = useGetIdentity();
  const { users, isPending: usersPending } = useUsers();
  if (identityPending || usersPending) return "pending";
  const me = users.find((user) => user.email === identity?.id);
  return me?.role === "super-admin" ? "granted" : "denied";
};

export const useIsSuperAdmin = (): boolean => useAdminAccess() === "granted";
