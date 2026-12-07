import type { Identifier } from "ra-core";
import { useGetIdentity, useTranslate } from "ra-core";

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
  const translate = useTranslate();
  const { identity, isPending } = useGetIdentity();
  const ownerId = note?.owner_id ?? note?.sales_id;
  const ownerEmail = note?.owner_email;
  const isCurrentUser =
    identity?.id != null &&
    ((ownerEmail != null && ownerEmail === identity.id) ||
      (ownerId != null && ownerId === identity.id));
  const lookedUpName = useOwnerName(ownerId, {
    enabled:
      note != null &&
      !isPending &&
      !isCurrentUser &&
      !ownerEmail &&
      ownerId != null,
  });
  // While the identity loads, the author is unknown: showing the e-mail now
  // would flash a user's own address before it turns into "Me".
  return {
    isCurrentUser,
    isResolving: isPending,
    // useOwnerName answers "??" when the lookup fails: never show it.
    name:
      ownerEmail ||
      (lookedUpName && lookedUpName !== "??" ? lookedUpName : "") ||
      translate("resources.notes.unknown_author"),
  };
};
