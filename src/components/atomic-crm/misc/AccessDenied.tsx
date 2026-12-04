import { useTranslate } from "ra-core";
import { useNavigate } from "react-router";
import { Lock } from "lucide-react";
import { EmptyState } from "./EmptyState";

/**
 * Shown to a signed-in user who opens a super-admin screen. It replaces the
 * silent redirect to the home page: the user sees why the screen is closed.
 */
export const AccessDenied = () => {
  const translate = useTranslate();
  const navigate = useNavigate();
  return (
    <EmptyState
      icon={Lock}
      title={translate("crm.access_denied.title")}
      action={{
        action: "backToHome",
        label: translate("crm.access_denied.back"),
        onClick: () => navigate("/"),
      }}
    />
  );
};
