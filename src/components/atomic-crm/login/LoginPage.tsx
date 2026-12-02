import { useEffect, useRef, useState, type FormEvent } from "react";
import { useLogin, useTranslate } from "ra-core";
import { Button } from "@/components/ui/button";
import { InputControl } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Notification } from "@/components/admin/notification";
import { CosmoMark } from "../layout/CosmoMark";

/** Code the server answers (401) when the account needs an authenticator code. */
const TOTP_REQUIRED = "totp_required";

// Interface text is French: it is the user's domain language.
const MESSAGES = {
  wrongCredentials: "E-mail, mot de passe ou code incorrect.",
  tooManyAttempts:
    "Trop de tentatives. Patientez quelques minutes avant de réessayer.",
  unavailable: "Le service de connexion est indisponible. Réessayez plus tard.",
  other: "La connexion a échoué. Réessayez.",
  totpHelp:
    "Saisissez le code à 6 chiffres de votre application d'authentification.",
  totpPattern: "6 à 8 chiffres",
};

/** Maps a failed login to what the person should read. */
function loginErrorMessage(error: unknown): string {
  const status = (error as { status?: number } | null)?.status;
  if (status === 401) return MESSAGES.wrongCredentials;
  if (status === 429) return MESSAGES.tooManyAttempts;
  if (status === 503) return MESSAGES.unavailable;
  return MESSAGES.other;
}

const isTotpRequired = (error: unknown) => {
  const failure = error as { status?: number; body?: { code?: string } } | null;
  return failure?.status === 401 && failure.body?.code === TOTP_REQUIRED;
};

/**
 * Login page of the HTTP backend: e-mail, password, and the authenticator
 * code only once the server asks for it. One surface: the fields sit in rows
 * of a single container, which carries the only focus ring.
 */
export const LoginPage = (props: { redirectTo?: string }) => {
  const translate = useTranslate();
  const brand = translate("crm.shell.brand");
  const login = useLogin();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [totp, setTotp] = useState("");
  const [needsTotp, setNeedsTotp] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();
  const totpRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (needsTotp) totpRef.current?.focus();
  }, [needsTotp]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setLoading(true);
    setError(undefined);
    try {
      await login(
        { email, password, ...(needsTotp ? { totp } : {}) },
        props.redirectTo,
      );
    } catch (failure) {
      if (isTotpRequired(failure) && !needsTotp) {
        // Asking for the code is the next step, not a failure.
        setNeedsTotp(true);
      } else {
        setError(loginErrorMessage(failure));
        // A refused code is never reused.
        if (needsTotp) setTotp("");
      }
      setLoading(false);
    }
  };

  const field =
    "h-10 rounded-none border-0 bg-transparent px-3 pt-0 shadow-none aria-invalid:border-0";
  const labelClass = "block px-3 pt-2 text-xs text-muted-foreground";
  const invalid = error ? true : undefined;

  return (
    <div className="min-h-dvh flex items-center justify-center p-4 pt-[max(1rem,env(safe-area-inset-top))] pr-[max(1rem,env(safe-area-inset-right))] pb-[max(1rem,env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))]">
      <form
        onSubmit={submit}
        className="w-full max-w-sm space-y-4"
        aria-labelledby="login-title"
      >
        <div className="flex flex-col items-center gap-3">
          <span
            aria-hidden="true"
            className="flex size-10 items-center justify-center rounded-lg bg-primary text-primary-foreground"
          >
            <CosmoMark className="w-7" />
          </span>
          <h1
            id="login-title"
            className="text-2xl font-semibold tracking-tight"
          >
            {brand}
          </h1>
        </div>
        <div
          data-testid="login-surface"
          className="divide-y divide-input rounded-md border border-input focus-within:outline-2 focus-within:outline-ring has-[[aria-invalid=true]]:border-destructive"
        >
          <div>
            <Label htmlFor="login-email" className={labelClass}>
              Adresse e-mail
            </Label>
            <InputControl
              id="login-email"
              type="email"
              name="email"
              autoComplete="username"
              required
              autoFocus
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              aria-invalid={invalid}
              aria-describedby={error ? "login-error" : undefined}
              className={field}
            />
          </div>
          <div>
            <Label htmlFor="login-password" className={labelClass}>
              Mot de passe
            </Label>
            <InputControl
              id="login-password"
              type="password"
              name="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              aria-invalid={invalid}
              aria-describedby={error ? "login-error" : undefined}
              className={field}
            />
          </div>
          {needsTotp && (
            <div>
              <Label htmlFor="login-totp" className={labelClass}>
                Code de l'application d'authentification
              </Label>
              <InputControl
                id="login-totp"
                ref={totpRef}
                type="text"
                name="totp"
                inputMode="numeric"
                autoComplete="one-time-code"
                aria-describedby={
                  error ? "login-totp-help login-error" : "login-totp-help"
                }
                title={MESSAGES.totpPattern}
                required
                pattern="\d{6,8}"
                value={totp}
                onChange={(e) => setTotp(e.target.value)}
                aria-invalid={invalid}
                className={field}
              />
            </div>
          )}
        </div>
        {/* Always mounted so screen readers announce the text when it appears. */}
        <p
          id="login-totp-help"
          role="status"
          className="text-sm text-muted-foreground"
        >
          {needsTotp ? MESSAGES.totpHelp : ""}
        </p>
        <p
          id="login-error"
          role="alert"
          className="min-h-5 text-sm text-destructive"
        >
          {error}
        </p>
        <Button type="submit" className="w-full" disabled={loading}>
          Se connecter
        </Button>
      </form>
      <Notification />
    </div>
  );
};
