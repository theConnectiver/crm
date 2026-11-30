import { useGetIdentity, useGetList } from "ra-core";

export type CrmUser = { id: number; email: string; role: string };
export type Organization = { id: number; name: string };

/** CRM users, for the owner picker and the owner filter. */
export const useUsers = () => {
  const { data, isPending } = useGetList<CrmUser>("users", {
    pagination: { page: 1, perPage: 100 },
    sort: { field: "email", order: "ASC" },
  });
  return { users: data ?? [], isPending };
};

/** The signed-in user: the identity id is the session e-mail. */
export const useCurrentUser = (): CrmUser | undefined => {
  const { identity } = useGetIdentity();
  const { users } = useUsers();
  return users.find((user) => user.email === identity?.id);
};
