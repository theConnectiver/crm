import { useEffect, useRef, useState, type FormEvent } from "react";
import { useLogin } from "ra-core";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Notification } from "@/components/admin/notification";
import { useConfigurationContext } from "@/components/atomic-crm/root/ConfigurationContext.tsx";

/** Code the server answers (401) when the account needs an authenticator code. */
const TOTP_REQUIRED = "totp_required";

// Interface text is French: it is the user's domain language.
const MESSAGES = {
  wrongCredentials: "E-mail, mot de passe ou code incorrect.",
  tooManyAttempts:
    "Trop de tentatives. Patientez quelques minutes avant de réessayer.",
  unavailable: "Le service de connexion est indisponible. Réessayez plus tard.",
  other: "La connexion a échoué. Réessayez.",
  totpHelp: "Saisissez le code de votre application d'authentification.",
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
  const { title } = useConfigurationContext();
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
      }
      setLoading(false);
    }
  };

  const field =
    "h-11 rounded-none border-0 bg-transparent px-3 shadow-none focus-visible:ring-0 dark:bg-transparent";

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <form
        onSubmit={submit}
        className="w-full max-w-sm space-y-4"
        aria-labelledby="login-title"
      >
        <h1
          id="login-title"
          className="text-center text-2xl font-semibold tracking-tight"
        >
          {title}
        </h1>
        <div className="divide-y divide-input rounded-md border border-input focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50">
          <div>
            <Label htmlFor="login-email" className="sr-only">
              Adresse e-mail
            </Label>
            <Input
              id="login-email"
              type="email"
              name="email"
              autoComplete="username"
              placeholder="Adresse e-mail"
              required
              autoFocus
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              aria-invalid={error ? true : undefined}
              className={field}
            />
          </div>
          <div>
            <Label htmlFor="login-password" className="sr-only">
              Mot de passe
            </Label>
            <Input
              id="login-password"
              type="password"
              name="password"
              autoComplete="current-password"
              placeholder="Mot de passe"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              aria-invalid={error ? true : undefined}
              className={field}
            />
          </div>
          {needsTotp && (
            <div>
              <Label htmlFor="login-totp" className="sr-only">
                Code d'authentification
              </Label>
              <Input
                id="login-totp"
                ref={totpRef}
                type="text"
                name="totp"
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="Code d'authentification"
                aria-describedby="login-totp-help"
                required
                pattern="\d{6,8}"
                value={totp}
                onChange={(e) => setTotp(e.target.value)}
                aria-invalid={error ? true : undefined}
                className={field}
              />
            </div>
          )}
        </div>
        {needsTotp && (
          <p id="login-totp-help" className="text-sm text-muted-foreground">
            {MESSAGES.totpHelp}
          </p>
        )}
        <p role="alert" className="min-h-5 text-sm text-destructive">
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
