"use client"

import * as React from "react"
import { Radio as RadioPrimitive } from "@base-ui/react/radio"
import { RadioGroup as RadioGroupPrimitive } from "@base-ui/react/radio-group"

import { cn } from "@/lib/utils"

// A radio group drawn as joined buttons: one choice among a few, always
// visible. The selected option is filled.
function Segmented({ className, ...props }: RadioGroupPrimitive.Props) {
  return (
    <RadioGroupPrimitive
      data-slot="segmented"
      className={cn(
        "inline-flex w-fit max-w-full items-center gap-0.5 rounded-md bg-muted p-0.5",
        className
      )}
      {...props}
    />
  )
}

function SegmentedItem({
  className,
  children,
  ...props
}: RadioPrimitive.Root.Props) {
  return (
    <RadioPrimitive.Root
      data-slot="segmented-item"
      className={cn(
        "inline-flex h-9 max-md:h-11 min-w-0 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-sm border-0 bg-transparent px-3 text-sm font-medium whitespace-nowrap text-muted-foreground outline-0 transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring data-checked:bg-background data-checked:text-foreground data-checked:shadow-xs data-disabled:cursor-not-allowed data-disabled:opacity-50",
        className
      )}
      {...props}
    >
      {children}
    </RadioPrimitive.Root>
  )
}

// Level-3 filter: small removable-looking pills, one selectable at a time via
// aria-pressed. 44 px target on a phone, 32 px above.
function Chip({
  className,
  selected = false,
  ...props
}: React.ComponentProps<"button"> & { selected?: boolean }) {
  return (
    <button
      type="button"
      data-slot="chip"
      aria-pressed={selected}
      className={cn(
        "inline-flex h-8 max-md:h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-input bg-transparent px-3 text-sm whitespace-nowrap text-muted-foreground outline-0 transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring aria-pressed:border-transparent aria-pressed:bg-foreground aria-pressed:text-background disabled:pointer-events-none disabled:opacity-50",
        className
      )}
      {...props}
    />
  )
}

function Chips({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="chips"
      className={cn("flex flex-wrap items-center gap-2", className)}
      {...props}
    />
  )
}

export { Segmented, SegmentedItem, Chip, Chips }
