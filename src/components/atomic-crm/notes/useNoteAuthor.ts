import type { Identifier } from "ra-core";
import { useGetIdentity } from "ra-core";

import { useOwnerName } from "../ownership/useOwnerName";

type NoteWithAuthor = {
  owner_id?: Identifier | null;
  owner_email?: string | null;
  sales_id?: Identifier | null;
};

/**
 * Author of a note: `owner_email` comes with the notes summary views, so no
 * extra request is needed; a note without it (older data, demo mode) falls
 * back to a lookup by owner id. The identity id is the session e-mail with the
 * HTTP provider and a numeric id in demo mode, so both are compared.
 */
export const useNoteAuthor = (note?: NoteWithAuthor | null) => {
  const { identity } = useGetIdentity();
  const ownerId = note?.owner_id ?? note?.sales_id;
  const ownerEmail = note?.owner_email;
  const isCurrentUser =
    identity?.id != null &&
    ((ownerEmail != null && ownerEmail === identity.id) ||
      (ownerId != null && ownerId === identity.id));
  const lookedUpName = useOwnerName(ownerId, {
    enabled: note != null && !isCurrentUser && !ownerEmail && ownerId != null,
  });
  return { isCurrentUser, name: ownerEmail || lookedUpName };
};
