import { useEffect, useRef, useState, type FormEvent } from "react";
import { useLogin, useTranslate } from "ra-core";
import { Button } from "@/components/ui/button";
import { InputControl } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Notification } from "@/components/admin/notification";
import { CosmoMark } from "../layout/CosmoMark";
import { ActionGlyph, IconAction } from "../misc/IconAction";
import { oauthNextPath } from "./oauthNext";
import "./login-brand.css";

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
  tagline: "Contacts, messages et agenda, au même endroit.",
  showInput: "Afficher le mot de passe",
  hideInput: "Masquer le mot de passe",
};

/** Maps a failed login to what the person should read. */
function loginErrorMessage(error: unknown): string {
  const status = (error as { status?: number } | null)?.status;
  if (status === 401) return MESSAGES.wrongCredentials;
  if (status === 429) {
    const seconds = (error as { retryAfterSeconds?: number }).retryAfterSeconds;
    if (!seconds) return MESSAGES.tooManyAttempts;
    const minutes = Math.max(1, Math.ceil(seconds / 60));
    return `Trop de tentatives. Réessayez dans ${minutes} minute${minutes > 1 ? "s" : ""}.`;
  }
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
  const [revealed, setRevealed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();
  const totpRef = useRef<HTMLInputElement>(null);
  // A ref, not state: a burst of submits lands before a re-render.
  const inFlight = useRef(false);

  useEffect(() => {
    if (needsTotp) totpRef.current?.focus();
  }, [needsTotp]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (inFlight.current) return;
    inFlight.current = true;
    setLoading(true);
    setError(undefined);
    try {
      const oauthNext = oauthNextPath(window.location.search);
      await login(
        { email, password, ...(needsTotp ? { totp } : {}) },
        props.redirectTo,
      );
      // A full navigation: the consent page is served by the server, not the front.
      if (oauthNext) window.location.assign(oauthNext);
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
      inFlight.current = false;
    }
  };

  const field =
    "h-10 rounded-none border-0 bg-transparent px-3 pt-0 shadow-none aria-invalid:border-0";
  const labelClass = "block px-3 pt-2 text-xs text-muted-foreground";
  const invalid = error ? true : undefined;

  return (
    <div
      data-testid="login-page"
      className="login-page grid min-h-dvh grid-rows-[1fr_auto] bg-background lg:grid-cols-[1.15fr_1fr] lg:grid-rows-1"
    >
      {/* Brand zone: dark in both themes. Its padding carries the top and side safe areas. */}
      <header
        data-testid="login-brand"
        className="login-sky flex flex-col items-center justify-center gap-4 pr-[max(1rem,env(safe-area-inset-right))] pl-[max(1rem,env(safe-area-inset-left))] pt-[max(1.5rem,env(safe-area-inset-top))] pb-8 text-center text-[#ecebff] lg:gap-6 lg:p-16"
      >
        <div
          data-testid="login-mascot"
          aria-hidden="true"
          className="login-mascot w-36 text-white lg:w-72"
        >
          <CosmoMark className="block w-full" />
        </div>
        <h1
          id="login-title"
          className="text-2xl font-bold tracking-[0.14em] lg:mt-4 lg:text-5xl"
        >
          {brand}
        </h1>
        <span
          aria-hidden="true"
          className="login-rule h-0.5 w-12 rounded-full"
        />
        <p className="login-tagline max-w-xs text-sm text-balance text-[#d4d2f5] lg:max-w-sm lg:text-lg">
          {MESSAGES.tagline}
        </p>
      </header>
      {/* Form zone: follows the theme. Its padding carries the bottom and side safe areas. */}
      <div
        data-testid="login-form-zone"
        className="flex items-start justify-center pr-[max(1rem,env(safe-area-inset-right))] pl-[max(1rem,env(safe-area-inset-left))] pt-6 pb-[max(1rem,env(safe-area-inset-bottom))] lg:items-center lg:p-16"
      >
        <form
          onSubmit={submit}
          className="w-full max-w-sm rounded-2xl border border-border/60 bg-card p-6 shadow-md md:p-8"
          aria-labelledby="login-heading"
        >
          <h2
            id="login-heading"
            className="mb-1 text-2xl font-semibold tracking-[-0.02em]"
          >
            Connexion
          </h2>
          <p className="mb-5 text-sm text-muted-foreground">
            Entrez vos identifiants pour accéder à votre espace.
          </p>
          <div
            data-testid="login-surface"
            className="divide-y divide-input rounded-xl border border-input focus-within:outline-2 focus-within:outline-(--login-focus) has-[[aria-invalid=true]]:border-destructive"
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
            <div className="relative">
              <Label htmlFor="login-password" className={labelClass}>
                Mot de passe
              </Label>
              <InputControl
                id="login-password"
                type={revealed ? "text" : "password"}
                name="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                aria-invalid={invalid}
                aria-describedby={error ? "login-error" : undefined}
                className={`${field} pr-14`}
              />
              {/* The container carries the only focus outline: the button draws none. */}
              <IconAction
                action={revealed ? "hide" : "reveal"}
                label={revealed ? MESSAGES.hideInput : MESSAGES.showInput}
                onClick={() => setRevealed((current) => !current)}
                className="absolute right-1 bottom-1 focus-visible:bg-muted focus-visible:outline-none max-md:right-0 max-md:bottom-0"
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
            className="mt-3 text-sm text-muted-foreground empty:mt-0"
          >
            {needsTotp ? MESSAGES.totpHelp : ""}
          </p>
          <p
            id="login-error"
            role="alert"
            aria-live="assertive"
            className="mt-3 flex items-start gap-2 text-sm text-destructive empty:mt-0"
          >
            {error && (
              <>
                <ActionGlyph
                  action="loadError"
                  className="mt-0.5 size-4 shrink-0"
                />
                <span>{error}</span>
              </>
            )}
          </p>
          <Button
            type="submit"
            className="mt-5 h-11 w-full shadow-sm bg-(color:--login-accent) text-(color:--login-on-accent) hover:bg-(color:--login-accent-hover) focus-visible:outline-(--login-focus)"
            disabled={loading}
          >
            Se connecter
          </Button>
        </form>
      </div>
      <Notification
        position="top-center"
        className="toaster group max-md:!top-[max(1rem,env(safe-area-inset-top))] max-md:[--width:calc(100vw-2rem)]!"
      />
    </div>
  );
};
