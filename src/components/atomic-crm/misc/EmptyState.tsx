import type { LucideIcon } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";

import { cn } from "@/lib/utils";
import { IconAction } from "./IconAction";

type EmptyStateAction = Pick<
  ComponentProps<typeof IconAction>,
  "action" | "label" | "onClick" | "variant"
>;

/**
 * What a screen shows when there is nothing to list: a tinted icon chip (when the
 * caller has one), one sentence and, when a next step exists, at most one primary
 * action. The caller passes the icon of its own screen (the navigation icon), never
 * an action icon.
 */
export const EmptyState = ({
  icon: Icon,
  title,
  children,
  headingLevel = 2,
  hint,
  action,
  actionNode,
  className,
  role,
}: {
  icon?: LucideIcon;
  /** Heading of the empty area; omit it when the sentence alone is enough. */
  title?: ReactNode;
  /** The sentence shown when there is no `hint`: one calm line saying what will appear here. */
  children?: ReactNode;
  /** Level of the title heading: 2 by default, 1 on a screen with no other title, 3 inside a section that already has an h2. */
  headingLevel?: 1 | 2 | 3 | 4;
  /** One calm line under the title that says what will appear here. */
  hint?: ReactNode;
  action?: EmptyStateAction;
  /** A single primary action already drawn (a create button). Ignored when `action` is given. */
  actionNode?: ReactNode;
  className?: string;
  role?: string;
}) => {
  const Heading = `h${headingLevel}` as const;
  const sentence = hint ?? children;
  return (
    <div
      data-slot="empty-state"
      role={role}
      className={cn(
        "flex flex-col items-center gap-3 px-4 py-12 text-center max-md:py-8",
        className,
      )}
    >
      {Icon ? (
        <span
          data-slot="empty-icon"
          className="flex size-12 items-center justify-center rounded-2xl bg-brand-soft text-brand-strong"
        >
          <Icon aria-hidden="true" className="size-6" />
        </span>
      ) : null}
      {title ? (
        <Heading className="max-w-xs text-base font-medium text-pretty">
          {title}
        </Heading>
      ) : null}
      {sentence ? (
        <p className="max-w-xs text-sm text-muted-foreground text-pretty">
          {sentence}
        </p>
      ) : null}
      {action ? <IconAction variant="outline" {...action} /> : actionNode}
    </div>
  );
};
