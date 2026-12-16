import { useListContext, useTranslate } from "ra-core";

import { useErrorText } from "../providers/commons/errors";
import { ActionGlyph, IconAction } from "./IconAction";

const focusOnMount = (node: HTMLElement | null) => node?.focus();

/**
 * What a screen shows when its data could not load: the cause in French and a
 * "Réessayer" action. It replaces the empty state, which would claim the list
 * holds nothing. No frame: the text sits on the page surface.
 */
export const ErrorState = ({
  error,
  onRetry,
  title,
  message,
  details,
  autoFocus = false,
}: {
  error: unknown;
  onRetry?: () => void;
  /** Overrides the default "Impossible de charger les données" heading. */
  title?: string;
  /** Overrides the sentence derived from `error`. */
  message?: string;
  /** Technical text (error message, stack), collapsed until opened. */
  details?: string;
  /**
   * Moves focus to the title on mount. Only for a screen-level failure, where
   * the person has nothing else to act on; widgets announce through role="alert"
   * and keep focus where it was.
   */
  autoFocus?: boolean;
}) => {
  const translate = useTranslate();
  const errorText = useErrorText();
  return (
    <div
      role="alert"
      className="flex flex-col items-center gap-3 px-4 py-12 text-center max-md:py-8"
    >
      <ActionGlyph
        action="loadError"
        data-slot="error-icon"
        className="size-10 text-muted-foreground"
      />
      <h2
        ref={autoFocus ? focusOnMount : undefined}
        tabIndex={autoFocus ? -1 : undefined}
        className="text-base font-semibold"
      >
        {title ?? translate("crm.errors.load_title")}
      </h2>
      <p className="text-sm text-muted-foreground">
        {message ?? errorText(error)}
      </p>
      {onRetry ? (
        <IconAction
          action="retry"
          variant="outline"
          label={translate("crm.errors.retry")}
          type="button"
          onClick={onRetry}
        />
      ) : null}
      {details ? (
        <details className="w-full max-w-lg text-left text-xs text-muted-foreground">
          <summary className="cursor-pointer text-center">
            {translate("crm.errors.details")}
          </summary>
          <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-words">
            {details}
          </pre>
        </details>
      ) : null}
    </div>
  );
};

/**
 * Inside a list: the error state when the list failed to load, nothing
 * otherwise. Render it before the empty state and skip the empty state while
 * it shows.
 */
export const ListErrorState = () => {
  const { error, refetch } = useListContext();
  if (!error) return null;
  return <ErrorState error={error} onRetry={() => void refetch()} />;
};
