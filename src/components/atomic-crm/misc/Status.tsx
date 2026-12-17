import { Circle } from "lucide-react";

import { cn } from "@/lib/utils";

import { useConfigurationContext } from "../root/ConfigurationContext";
import { useStatusLabel } from "./useStatusLabel";

/**
 * A status is never colour alone: a coloured icon plus its visible label.
 */
export const Status = ({
  status,
  className,
}: {
  status: string;
  className?: string;
}) => {
  const { noteStatuses } = useConfigurationContext();
  const statusLabel = useStatusLabel();
  if (!status || !noteStatuses) return null;
  const statusObject = noteStatuses.find((s: any) => s.value === status);

  if (!statusObject) return null;
  return (
    <span
      className={cn(
        "inline-flex min-w-0 max-w-full items-center gap-1 text-xs text-foreground",
        className,
      )}
    >
      <Circle
        aria-hidden="true"
        className="size-2.5 shrink-0 fill-current"
        style={{ color: statusObject.color }}
      />
      <span className="truncate">{statusLabel(statusObject)}</span>
    </span>
  );
};
