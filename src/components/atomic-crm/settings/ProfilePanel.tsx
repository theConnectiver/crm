import { useGetIdentity, useGetOne } from "ra-core";
import { useInRouterContext } from "react-router";

import { Avatar, AvatarFallback } from "@/components/ui/avatar";

import { AdministrationPage } from "../admin/AdministrationPage";
import { accountIdentity } from "../layout/accountIdentity";
import { IconActionLink } from "../misc/IconAction";
import { useT } from "./text";

/** A password is never shown: this is only the mask of the row. */
const PASSWORD_MASK = "••••••••••";
const ROW =
  "flex min-h-14 items-center justify-between gap-3 border-b border-border/60 last:border-b-0";

/**
 * Who is signed in: avatar, display name, domain, role and a password row. The
 * super-admin also gets the way to the account screen and the sentence that
 * explains it; nobody else sees an admin-only line.
 */
export const ProfilePanel = () => {
  const t = useT();
  const inRouter = useInRouterContext();
  const { data: identity } = useGetIdentity();
  const { data: user } = useGetOne(
    "sales",
    { id: identity?.id },
    { enabled: identity?.id !== undefined },
  );
  const who = accountIdentity(identity);
  const isAdmin = user?.role === "super-admin";
  const role = isAdmin ? t("profile.super_admin") : t("profile.user");

  return (
    <div className="flex max-w-[620px] flex-col gap-2">
      <div className="flex items-center gap-4 pb-4">
        <Avatar size="lg" aria-hidden="true" className="size-16 text-xl">
          <AvatarFallback className="bg-brand-soft font-semibold text-brand-strong">
            {who.name.charAt(0).toUpperCase()}
          </AvatarFallback>
        </Avatar>
        <div className="flex min-w-0 flex-col">
          <p className="truncate text-xl font-semibold tracking-[-0.01em]">
            {who.name}
          </p>
          {who.name !== who.email && (
            <p className="truncate text-sm text-muted-foreground">
              {who.email}
            </p>
          )}
        </div>
      </div>
      <dl className="text-sm">
        <div className={ROW}>
          <dt className="text-muted-foreground">{t("profile.domain")}</dt>
          <dd className="font-mono break-all">{who.domain}</dd>
        </div>
        <div className={ROW}>
          <dt className="text-muted-foreground">{t("profile.role")}</dt>
          <dd>{user ? role : ""}</dd>
        </div>
        <div className={ROW}>
          <dt className="text-muted-foreground">{t("profile.password")}</dt>
          <dd className="flex items-center gap-2">
            <span aria-hidden="true">{PASSWORD_MASK}</span>
            {isAdmin && inRouter && (
              <IconActionLink
                action="setPassword"
                label={t("profile.change_password")}
                to={AdministrationPage.path}
              />
            )}
          </dd>
        </div>
      </dl>
      {isAdmin && (
        <p className="text-xs text-muted-foreground">{t("profile.note")}</p>
      )}
    </div>
  );
};
