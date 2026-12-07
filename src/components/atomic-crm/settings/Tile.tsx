import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/** One raised surface on the canvas. It never holds another tile. */
export const Tile = ({
  children,
  className,
  ...props
}: React.ComponentProps<"div">) => (
  <div
    data-slot="tile"
    className={cn(
      "rounded-2xl border border-border/60 bg-card p-5 shadow-xs max-md:p-4",
      className,
    )}
    {...props}
  >
    {children}
  </div>
);

/** Title block of a screen: 28 px heading, one muted line, the primary action on the right. */
export const ScreenHeader = ({
  title,
  subtitle,
  action,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  action?: ReactNode;
}) => (
  <header className="flex items-start justify-between gap-4">
    <div className="flex min-w-0 flex-col gap-1">
      <h1 className="text-[28px] leading-tight font-semibold tracking-[-0.02em] max-md:text-2xl">
        {title}
      </h1>
      {subtitle ? (
        <p className="max-w-[60ch] text-sm text-muted-foreground">{subtitle}</p>
      ) : null}
    </div>
    {action}
  </header>
);

/** A 40 px tinted icon chip: a glyph background, not a surface. */
export const IconChip = ({
  icon: Icon,
  className,
}: {
  icon: LucideIcon;
  className?: string;
}) => (
  <span
    data-slot="icon-chip"
    aria-hidden="true"
    className={cn(
      "flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand-strong",
      className,
    )}
  >
    <Icon className="size-5" />
  </span>
);

/** Loading placeholder of a list: rows with a chip and two lines. */
export const RowsSkeleton = ({ label }: { label: string }) => (
  <div role="status" aria-busy="true" className="flex flex-col gap-2">
    <span className="sr-only">{label}</span>
    {[0, 1, 2].map((row) => (
      <div key={row} className="flex items-center gap-3 py-2">
        <div className="size-10 shrink-0 animate-pulse rounded-xl bg-muted" />
        <div className="flex flex-1 flex-col gap-2">
          <div className="h-3.5 w-1/3 animate-pulse rounded bg-muted" />
          <div className="h-3 w-1/2 animate-pulse rounded bg-muted" />
        </div>
      </div>
    ))}
  </div>
);
