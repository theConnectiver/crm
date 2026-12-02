import { useListContext, useTranslate } from "ra-core";

import { Button } from "@/components/ui/button";
import { useErrorText } from "../providers/commons/errors";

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
      className="flex flex-col items-start gap-3 px-1 py-10 max-md:py-8"
    >
      <h2 className="text-base font-semibold">
        {translate("crm.errors.load_title")}
      </h2>
      <p className="text-sm text-muted-foreground">{errorText(error)}</p>
      {onRetry ? (
        <Button
          type="button"
          variant="outline"
          className="max-md:h-11 max-md:min-w-11"
          onClick={onRetry}
        >
          {translate("crm.errors.retry")}
        </Button>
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
