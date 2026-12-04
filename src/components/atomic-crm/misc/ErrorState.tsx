import { useListContext, useTranslate } from "ra-core";

import { useErrorText } from "../providers/commons/errors";
import { ActionGlyph, IconAction } from "./IconAction";

/**
 * What a screen shows when its data could not load: the cause in French and a
 * "Réessayer" action. It replaces the empty state, which would claim the list
 * holds nothing. No frame: the text sits on the page surface.
 */
export const ErrorState = ({
  error,
  onRetry,
}: {
  error: unknown;
  onRetry?: () => void;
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
      <h2 className="text-base font-semibold">
        {translate("crm.errors.load_title")}
      </h2>
      <p className="text-sm text-muted-foreground">{errorText(error)}</p>
      {onRetry ? (
        <IconAction
          action="retry"
          variant="outline"
          label={translate("crm.errors.retry")}
          type="button"
          onClick={onRetry}
        />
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
