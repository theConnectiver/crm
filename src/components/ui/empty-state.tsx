import * as React from "react"
import { cn } from "@/lib/utils"

/**
 * Atomail empty state: centred, grey, 13 px, no frame. An optional title sits
 * above the message and an optional action (a button) below it.
 */
function EmptyState({
  className,
  title,
  children,
  action,
  ...props
}: Omit<React.ComponentProps<"div">, "title"> & {
  title?: React.ReactNode
  action?: React.ReactNode
}) {
  return (
    <div
      data-slot="empty-state"
      className={cn(
        "flex flex-col items-center justify-center gap-2 px-4 py-10 text-center text-[13px] text-muted-foreground",
        className
      )}
      {...props}
    >
      {title ? (
        <h2 className="text-base font-semibold text-foreground">{title}</h2>
      ) : null}
      {children ? <p>{children}</p> : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  )
}

export { EmptyState }
