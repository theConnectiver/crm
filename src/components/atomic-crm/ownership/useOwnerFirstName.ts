import type { Identifier } from "ra-core";

import { ownerDisplayName } from "./ownerDisplayName";
import { useOwnerName } from "./useOwnerName";

/** First name of a CRM user ("camille.martin@x.fr" -> "Camille"), looked up by id. Empty while loading, "??" on error. */
export const useOwnerFirstName = (
  id?: Identifier | null,
  options?: { enabled?: boolean },
): string => {
  const email = useOwnerName(id, options);
  if (!email || email === "??") return email;
  return ownerDisplayName({ email }).split(" ")[0] ?? email;
};
