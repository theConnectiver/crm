import { useTranslate } from "ra-core";
import { useEffect, useState } from "react";

import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

const SKELETON_DELAY_MS = 150;

/**
 * One loading state for async surfaces: nothing for the first 150 ms, so a fast
 * answer never flashes a skeleton, then a block of the exact height the final
 * content will take, so the page does not jump.
 */
export const LoadingState = ({
  height,
  rows,
  rowHeight,
  className,
}: {
  /** Final height of the content, as a number of pixels or any CSS length. */
  height?: number | string;
  /**
   * Mirrors a list: this many skeleton rows of `rowHeight` pixels each, the
   * same row height as the loaded list so nothing moves when data arrives.
   */
  rows?: number;
  rowHeight?: number;
  className?: string;
}) => {
  const translate = useTranslate();
  const [showSkeleton, setShowSkeleton] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setShowSkeleton(true), SKELETON_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);

  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      data-slot="loading-state"
      className={cn("w-full", className)}
      style={{ height: rows && rowHeight ? rows * rowHeight : height }}
    >
      <span className="sr-only">{translate("crm.errors.loading")}</span>
      {showSkeleton && rows && rowHeight ? (
        Array.from({ length: rows }, (_, index) => (
          <div
            key={index}
            aria-hidden="true"
            className="flex items-center"
            style={{ height: rowHeight }}
          >
            <Skeleton className="h-3/5 w-full" />
          </div>
        ))
      ) : showSkeleton ? (
        <Skeleton aria-hidden="true" className="size-full" />
      ) : null}
    </div>
  );
};
