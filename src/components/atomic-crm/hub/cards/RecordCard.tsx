import type { ReactNode } from "react";

/**
 * The one surface of a record card in the thread: a region with an accessible
 * name, centred (bubbles are left and right), one border, no fill and no box
 * inside it. The children are a row: text on the left, at most 2 controls.
 */
export const RecordCard = ({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) => (
  <section
    aria-label={label}
    className="flex w-full max-w-[85%] min-w-0 animate-in items-start gap-1 self-center rounded-2xl border border-border/60 bg-background px-3 text-sm shadow-xs duration-200 fade-in-0 slide-in-from-bottom-2 motion-reduce:animate-none md:max-w-[70%]"
  >
    {children}
  </section>
);
