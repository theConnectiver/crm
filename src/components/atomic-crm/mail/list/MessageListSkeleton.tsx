import { useTranslate } from "ra-core";

import { Skeleton } from "@/components/ui/skeleton";

const ROWS = 6;

/**
 * What the mail list shows while the first page loads: six rows with the same
 * rhythm as real rows (a round avatar and three lines), so the list does not
 * jump when the messages arrive. Announced once to screen readers.
 */
export const MessageListSkeleton = () => {
  const translate = useTranslate();
  return (
    <div
      role="status"
      aria-busy="true"
      data-slot="message-list-skeleton"
      className="flex flex-col"
    >
      <span className="sr-only">{translate("crm.errors.loading")}</span>
      {Array.from({ length: ROWS }, (_, row) => (
        <div
          key={row}
          data-row
          aria-hidden="true"
          className="flex items-start gap-3 border-b border-border/60 px-4 py-3.5"
        >
          <Skeleton className="size-9 shrink-0 rounded-full" />
          <div className="flex min-w-0 grow flex-col gap-2">
            <Skeleton className="h-3.5 w-1/3 max-w-full" />
            <Skeleton className="h-3.5 w-4/5 max-w-full" />
            <Skeleton className="h-3 w-3/5 max-w-full" />
          </div>
        </div>
      ))}
    </div>
  );
};
