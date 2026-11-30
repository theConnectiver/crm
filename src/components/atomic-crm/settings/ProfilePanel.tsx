import { useGetIdentity, useGetOne } from "ra-core";

import { accountIdentity } from "../layout/accountIdentity";
import { useT } from "./text";

/** Who is signed in, read from the `users` table (the account is managed in Domaines et comptes). */
export const ProfilePanel = () => {
  const t = useT();
  const { data: identity } = useGetIdentity();
  const { data: user } = useGetOne(
    "sales",
    { id: identity?.id },
    { enabled: identity?.id !== undefined },
  );
  const who = accountIdentity(identity);
  const role =
    user?.role === "super-admin" ? t("profile.super_admin") : t("profile.user");

  return (
    <dl className="grid max-w-[620px] grid-cols-[minmax(0,10rem)_1fr] gap-x-4 gap-y-3 text-sm">
      <dt className="text-muted-foreground">{t("profile.address")}</dt>
      <dd className="font-mono break-all">{who.email}</dd>
      <dt className="text-muted-foreground">{t("profile.domain")}</dt>
      <dd className="font-mono break-all">{who.domain}</dd>
      <dt className="text-muted-foreground">{t("profile.role")}</dt>
      <dd>{user ? role : ""}</dd>
      <dd className="col-span-2 text-xs text-muted-foreground">
        {t("profile.note")}
      </dd>
    </dl>
  );
};
