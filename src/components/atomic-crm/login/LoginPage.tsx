import { useEffect, useState } from "react";
import { useLogin, useTranslate } from "ra-core";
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
  const [error, setError] = useState<string>();
  const translate = useTranslate();

  // Coming back to the page (back button, bfcache) after the redirect: the
  // button must work again.
  useEffect(() => {
    const onPageShow = () => setLoading(false);
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, []);

  const handleClick = () => {
    setLoading(true);
    setError(undefined);
    login({}, props.redirectTo).catch((e) => {
      setLoading(false);
      setError(
        e?.message ||
          translate("crm.auth.sign_in_failed", { _: "Failed to log in." }),
      );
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
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </div>
      <Notification />
    </div>
  );
};
