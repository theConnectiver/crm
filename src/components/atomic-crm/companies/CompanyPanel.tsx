import type { ReactNode } from "react";

/** One raised tile of the company record: a quiet title, then its content. */
export const CompanyPanel = ({
  title,
  children,
  noGap,
}: {
  title: string;
  children?: ReactNode;
  noGap?: boolean;
}) => (
  <section className="rounded-2xl border border-border/60 bg-card p-5 text-sm shadow-xs">
    <h3 className="mb-3 text-xs font-medium uppercase tracking-[0.08em] text-muted-foreground">
      {title}
    </h3>
    <div className={noGap ? "flex flex-col" : "flex flex-col gap-1.5"}>
      {children}
    </div>
  </section>
);
