import { useState } from "react";
import { useLogin, useNotify, useTranslate } from "ra-core";
import { Button } from "@/components/ui/button";
import { Notification } from "@/components/admin/notification";
import { useConfigurationContext } from "@/components/atomic-crm/root/ConfigurationContext.tsx";

/**
 * Login page of the HTTP backend: one button that sends the browser to the
 * server, which runs the OIDC login with Stalwart. No form, no credential.
 */
export const LoginPage = (props: { redirectTo?: string }) => {
  const { title } = useConfigurationContext();
  const [loading, setLoading] = useState(false);
  const login = useLogin();
  const notify = useNotify();
  const translate = useTranslate();

  const handleClick = () => {
    setLoading(true);
    login({}, props.redirectTo).catch((error) => {
      setLoading(false);
      notify(error?.message || "crm.auth.sign_in_failed", {
        type: "error",
        messageArgs: { _: "Failed to log in." },
      });
    });
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="w-full max-w-sm space-y-6 text-center">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        <Button
          className="w-full cursor-pointer"
          disabled={loading}
          onClick={handleClick}
        >
          {translate("crm.auth.sign_in_stalwart", {
            _: "Sign in with Stalwart",
          })}
        </Button>
      </div>
      <Notification />
    </div>
  );
};
