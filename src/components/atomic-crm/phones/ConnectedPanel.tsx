import { useTranslate } from "ra-core";

import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";

import type { Device } from "./phonesApi";
import { useLongDate } from "./useLongDate";

/**
 * The devices allowed to sync, one per active app password. The server keeps
 * no session list yet, so this is the list it can vouch for: no "last seen".
 */
export const ConnectedPanel = ({
  devices,
}: {
  devices: Device[] | undefined;
}) => {
  const translate = useTranslate();
  const d = (key: string, _: string, args: object = {}) =>
    translate(`crm.devices.connected.${key}`, { _, ...args });
  const formatDate = useLongDate();

  return (
    <div className="flex flex-col">
      <p className="text-sm text-muted-foreground max-w-[520px]">
        {d(
          "intro",
          "Devices allowed to sync with your account: one per active app password.",
        )}
      </p>
      {devices?.length === 0 && (
        <EmptyState>{d("empty", "No connected device.")}</EmptyState>
      )}
      <ul className="mt-2">
        {devices?.map((device) => (
          <li
            key={device.id}
            className="flex flex-wrap items-center justify-between gap-3 py-3 border-b"
          >
            <div className="flex flex-col min-w-0 grow basis-60">
              <strong className="font-medium break-words">
                {device.description}
              </strong>
              {device.expiresAt !== null && (
                <span className="text-xs text-muted-foreground">
                  {d("expires_on", "Expires on %{date}", {
                    date: formatDate(device.expiresAt),
                  })}
                </span>
              )}
            </div>
            <Badge variant="ok">{d("authorized", "Authorized")}</Badge>
          </li>
        ))}
      </ul>
    </div>
  );
};
