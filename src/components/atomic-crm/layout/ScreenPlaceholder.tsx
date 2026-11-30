import { useTranslate } from "ra-core";
import type { ReactNode } from "react";
import { Navigate } from "react-router";

import { useAdminAccess } from "../admin/useIsSuperAdmin";

/**
 * Stand-in for a screen whose real page belongs to a later parcel (Antispam et
 * système, Accès IA). It keeps the route open: no "Page manquante".
 */
export const ScreenPlaceholder = ({ labelKey }: { labelKey: string }) => {
  const translate = useTranslate();
  return (
    <section>
      <h1 className="text-[22px] font-semibold">{translate(labelKey)}</h1>
      <p className="mt-6 text-center text-[13px] text-muted-foreground">
        {translate("crm.shell.not_available")}
      </p>
    </section>
  );
};

/** The server screens are super-admin only; anyone else goes back to the dashboard. */
const SuperAdminOnly = ({ children }: { children: ReactNode }) => {
  const access = useAdminAccess();
  if (access === "pending") return null;
  if (access === "denied") return <Navigate to="/" replace />;
  return children;
};

export const SystemPage = () => (
  <SuperAdminOnly>
    <ScreenPlaceholder labelKey="crm.shell.items.system" />
  </SuperAdminOnly>
);
SystemPage.path = "/system";

export const AiAccessPage = () => (
  <SuperAdminOnly>
    <ScreenPlaceholder labelKey="crm.shell.items.ai_access" />
  </SuperAdminOnly>
);
AiAccessPage.path = "/ai-access";
