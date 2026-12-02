import { useRefresh, useLoading, useTranslate } from "ra-core";
import { IconAction } from "@/components/atomic-crm/misc/IconAction";

/**
 * A button that refreshes the current view's data.
 *
 * When clicked, reloads data from the server. Shows a spinner animation during loading.
 * Included in the default top app bar. Hidden on small screens.
 *
 * @see {@link https://marmelab.com/shadcn-admin-kit/docs/refreshbutton/ RefreshButton documentation}
 */
export const RefreshButton = () => {
  const refresh = useRefresh();
  const loading = useLoading();
  const translate = useTranslate();

  const handleRefresh = () => {
    refresh();
  };

  return (
    <IconAction
      action="refresh"
      label={translate("ra.action.refresh", { _: "Refresh" })}
      onClick={handleRefresh}
      aria-busy={loading}
      className={
        loading
          ? "hidden sm:inline-flex [&_svg]:animate-spin"
          : "hidden sm:inline-flex"
      }
    />
  );
};
