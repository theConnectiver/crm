import type { ErrorInfo, ReactNode } from "react";
import { ErrorBoundary } from "react-error-boundary";

import { ErrorState } from "../misc/ErrorState";

/**
 * Last resort around the whole app, for an error the shell itself throws. It
 * has no providers to lean on, so its text is fixed French and "Réessayer"
 * reloads the page.
 */
export const RootErrorBoundary = ({ children }: { children: ReactNode }) => (
  <ErrorBoundary
    fallbackRender={({ error }) => (
      <main className="mx-auto flex min-h-dvh max-w-lg items-center">
        <ErrorState
          error={error}
          title="L'application a rencontré un problème"
          message="Rechargez la page pour continuer. Si le problème persiste, prévenez votre administrateur."
          details={
            error instanceof Error
              ? (error.stack ?? error.message)
              : String(error)
          }
          onRetry={() => window.location.reload()}
        />
      </main>
    )}
    onError={(error: unknown, info: ErrorInfo) => {
      console.error("Application error", error, {
        componentStack: info.componentStack,
      });
    }}
  >
    {children}
  </ErrorBoundary>
);
