import * as React from "react"

import { cn } from "@/lib/utils"

export type Chip = {
  key: string | number
  label: React.ReactNode
  ariaLabel?: string
  pressed: boolean
  disabled?: boolean
  onPick: () => void
}

const chipBase =
  "inline-flex h-11 w-11 items-center justify-center rounded-md text-base outline-0 select-none hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:pointer-events-none disabled:opacity-40 aria-pressed:bg-primary aria-pressed:text-primary-foreground aria-pressed:hover:bg-primary"

/**
 * A grid of toggle chips with roving focus: one Tab stop for the whole grid,
 * arrows move the focus (left/right by one, up/down by a row, Home/End to the
 * ends, disabled chips skipped), Enter or Space picks the focused chip.
 * `lead` blank cells shift the first chip (the first weekday of a month).
 */
export function ChipGrid({
  chips,
  columns,
  lead = 0,
  label,
  className,
  chipClassName,
}: {
  chips: Chip[]
  columns: number
  lead?: number
  label: string
  className?: string
  chipClassName?: string
}) {
  const refs = React.useRef<(HTMLButtonElement | null)[]>([])
  const [focused, setFocused] = React.useState<string | number | null>(null)
  const enabled = (i: number) => !!chips[i] && !chips[i].disabled
  const firstPressed = chips.findIndex((c) => c.pressed && !c.disabled)
  const fallback =
    firstPressed >= 0 ? firstPressed : chips.findIndex((c) => !c.disabled)
  const focusedIndex = chips.findIndex((c) => c.key === focused)
  const tabbable = enabled(focusedIndex) ? focusedIndex : fallback

  const move = (from: number, step: number) => {
    for (let i = from + step; i >= 0 && i < chips.length; i += step) {
      if (enabled(i)) {
        refs.current[i]?.focus()
        return
      }
    }
  }
  const onKeyDown = (event: React.KeyboardEvent, i: number) => {
    const steps: Record<string, number> = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -columns,
      ArrowDown: columns,
    }
    if (event.key in steps) {
      event.preventDefault()
      move(i, steps[event.key])
    } else if (event.key === "Home") {
      event.preventDefault()
      move(-1, 1)
    } else if (event.key === "End") {
      event.preventDefault()
      move(chips.length, -1)
    }
  }

  return (
    <div
      role="group"
      aria-label={label}
      className={cn("grid justify-items-center gap-y-1", className)}
      style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
    >
      {Array.from({ length: lead }, (_, i) => (
        <span key={`lead${i}`} aria-hidden />
      ))}
      {chips.map((chip, i) => (
        <button
          key={chip.key}
          ref={(el) => {
            refs.current[i] = el
          }}
          type="button"
          aria-label={chip.ariaLabel}
          aria-pressed={chip.pressed}
          disabled={chip.disabled}
          tabIndex={i === tabbable ? 0 : -1}
          className={cn(chipBase, chipClassName)}
          onFocus={() => setFocused(chip.key)}
          onKeyDown={(e) => onKeyDown(e, i)}
          onClick={chip.onPick}
        >
          {chip.label}
        </button>
      ))}
    </div>
  )
}
