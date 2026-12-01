import { useGetIdentity, useGetList, type Identifier } from "ra-core";

type CrmUser = { id: number; email: string };

/**
 * Numeric id (`users.id`) of the signed-in user, which is what `owner_id`
 * holds. With the HTTP provider the identity id is the session e-mail, so the
 * id is looked up in the users list (same query as the owner picker, so it is
 * served from the cache); a provider whose identity id already is a number
 * (demo data) is used as it is. `undefined` while it is not known yet.
 */
export const useMyUserId = (): Identifier | undefined => {
  const { identity } = useGetIdentity();
  const email = typeof identity?.id === "string" ? identity.id : undefined;
  const { data: users } = useGetList<CrmUser>(
    "users",
    {
      pagination: { page: 1, perPage: 100 },
      sort: { field: "email", order: "ASC" },
    },
    { enabled: email != null },
  );
  if (identity?.id == null) return undefined;
  if (email == null) return identity.id;
  return users?.find((user) => user.email === email)?.id;
};
