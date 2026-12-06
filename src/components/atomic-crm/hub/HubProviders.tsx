import type { ReactNode } from "react";
import { ShowBase, useTranslate } from "ra-core";
import type { ShowBaseProps } from "ra-core";

import { useHubEvents } from "./events/useHubEvents";

/**
 * Loads the contact for every part of the hub. The load error is drawn inside
 * the page (never as a notification): a refresh that fails while a loaded
 * contact is on screen leaves that contact in place. It also keeps the hub
 * queries fresh from the event stream (HUB-22).
 */
export const HubProviders = ({
  children,
  ...props
}: ShowBaseProps & { children: ReactNode }) => {
  useHubEvents();
  return (
    <ShowBase
      queryOptions={{
        onError: () => {
          /** The page shows its own error, and keeps a cached contact when offline. */
        },
      }}
      {...props}
    >
      {children}
    </ShowBase>
  );
};

export const HubLoadError = () => {
  const translate = useTranslate();
  return (
    <div className="p-4 text-center text-muted-foreground">
      {translate("resources.contacts.show.error_loading")}
    </div>
  );
};
