import { useEffect, type ErrorInfo, type ReactNode } from "react";
import { ErrorBoundary, type FallbackProps } from "react-error-boundary";
import { useTranslate } from "ra-core";
import { useLocation } from "react-router";

import { ErrorState } from "../misc/ErrorState";
import {
  forceReload,
  isChunkLoadError,
  reloadOnceForChunkError,
} from "../root/chunkReload";

const errorText = (error: unknown): string =>
  error instanceof Error ? (error.stack ?? error.message) : String(error);

const ScreenErrorFallback = ({ error, resetErrorBoundary }: FallbackProps) => {
  const translate = useTranslate();
  const isChunk = isChunkLoadError(error);
  // A failed chunk is cached by React.lazy: re-rendering cannot fix it, only a
  // reload can. Try that once on our own, then show the error state.
  useEffect(() => {
    if (isChunk) reloadOnceForChunkError();
  }, [isChunk]);
  return (
    <ErrorState
      error={error}
      title={translate(
        isChunk ? "crm.errors.chunk_title" : "crm.errors.render_title",
      )}
      message={translate(
        isChunk ? "crm.errors.chunk_message" : "crm.errors.render_message",
      )}
      details={errorText(error)}
      onRetry={isChunk ? forceReload : resetErrorBoundary}
      autoFocus
    />
  );
};

/**
 * Scopes a render error (or a failed lazy chunk) to the screen it happened in:
 * the shell around it stays usable. Moving to another route resets it.
 */
export const ScreenErrorBoundary = ({ children }: { children: ReactNode }) => {
  const { pathname } = useLocation();
  return (
    <ErrorBoundary
      FallbackComponent={ScreenErrorFallback}
      resetKeys={[pathname]}
      onReset={() => document.getElementById("main-content")?.focus()}
      onError={(error: unknown, info: ErrorInfo) => {
        console.error(`Screen error on ${pathname}`, error, {
          componentStack: info.componentStack,
        });
      }}
    >
      {children}
    </ErrorBoundary>
  );
};
