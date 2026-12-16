import type { ErrorInfo, ReactNode } from "react";
import { ErrorBoundary } from "react-error-boundary";

// The root fallback renders outside every provider (no i18n, no theme), so it
// is plain markup with its own two-language text and no ra-core hook.
const TEXT = {
  fr: {
    title: "L'application a rencontré un problème",
    message:
      "Rechargez la page pour continuer. Si le problème persiste, prévenez votre administrateur.",
    retry: "Réessayer",
  },
  en: {
    title: "The application ran into a problem",
    message:
      "Reload the page to continue. If the problem persists, contact your administrator.",
    retry: "Try again",
  },
};

const focusOnMount = (node: HTMLElement | null) => node?.focus();

const pickText = () =>
  navigator.language?.toLowerCase().startsWith("fr") ? TEXT.fr : TEXT.en;

/**
 * Last resort around the whole app, for an error the shell itself throws.
 * "Réessayer" reloads the page.
 */
export const RootErrorBoundary = ({
  children,
  onReload = () => window.location.reload(),
}: {
  children: ReactNode;
  onReload?: () => void;
}) => (
  <ErrorBoundary
    fallbackRender={() => {
      const text = pickText();
      return (
        <main className="mx-auto flex min-h-dvh max-w-lg items-center">
          <div
            role="alert"
            className="flex flex-col items-center gap-3 px-4 py-12 text-center"
          >
            <h2
              ref={focusOnMount}
              tabIndex={-1}
              className="text-base font-semibold"
            >
              {text.title}
            </h2>
            <p className="text-sm text-muted-foreground">{text.message}</p>
            <button
              type="button"
              onClick={onReload}
              className="inline-flex h-9 items-center rounded-md border px-4 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              {text.retry}
            </button>
          </div>
        </main>
      );
    }}
    onError={(error: unknown, info: ErrorInfo) => {
      console.error("Application error", error, {
        componentStack: info.componentStack,
      });
    }}
  >
    {children}
  </ErrorBoundary>
);
