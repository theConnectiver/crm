import type { Identifier } from "ra-core";
import { useGetManyAggregate } from "ra-core";

import type { CrmUser } from "./useOwnership";

/** Display name of a CRM user (their e-mail), looked up by id. */
export const useOwnerName = (
  id?: Identifier | null,
  options?: { enabled?: boolean },
) => {
  const { data, error } = useGetManyAggregate<CrmUser>(
    "users",
    { ids: id != null ? [Number(id)] : [] },
    { enabled: options?.enabled ?? id != null },
  );
  return data?.[0]?.email ?? (error ? "??" : "");
};
