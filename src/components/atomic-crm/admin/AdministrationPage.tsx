import { useTranslate } from "ra-core";
import { Navigate } from "react-router";

import { AccountsPanel } from "./AccountsPanel";
import { DomainsPanel } from "./DomainsPanel";
import { useAdminAccess } from "./useIsSuperAdmin";

/**
 * The Administration module. Only the super-admin sees it; anyone else is sent
 * back to the dashboard (and the server would answer 403 to every call anyway).
 */
export const AdministrationPage = () => {
  const translate = useTranslate();
  const access = useAdminAccess();
  if (access === "pending") return null;
  if (access === "denied") return <Navigate to="/" replace />;
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold">{translate("crm.admin.title")}</h1>
      <AccountsPanel />
      <DomainsPanel />
    </div>
  );
};

AdministrationPage.path = "/administration";
