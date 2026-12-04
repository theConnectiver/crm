"use client"

import * as React from "react"

import { Switch } from "@/components/ui/switch"
import { cn } from "@/lib/utils"

type SwitchRowProps = Omit<
  React.ComponentProps<typeof Switch>,
  "children" | "onChange"
> & {
  label: React.ReactNode
  description?: React.ReactNode
}

// A 56 px row: label (and optional help text) on the left, a switch on the
// right. The whole row is the label, so a tap anywhere toggles the switch.
function SwitchRow({
  label,
  description,
  className,
  id,
  ...props
}: SwitchRowProps) {
  const autoId = React.useId()
  const switchId = id ?? autoId
  return (
    <label
      data-slot="switch-row"
      htmlFor={switchId}
      className={cn(
        "flex min-h-14 w-full cursor-pointer items-center justify-between gap-3 py-2 has-[[data-disabled]]:cursor-not-allowed",
        className
      )}
    >
      <span className="flex min-w-0 flex-col">
        <span className="text-sm font-medium">{label}</span>
        {description ? (
          <span className="text-xs text-muted-foreground">{description}</span>
        ) : null}
      </span>
      <Switch id={switchId} {...props} />
    </label>
  )
}

export { SwitchRow }
