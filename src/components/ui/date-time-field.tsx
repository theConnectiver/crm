"use client"

import * as React from "react"

import { Button } from "@/components/ui/button"
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import { Switch } from "@/components/ui/switch"
import { useIsMobile } from "@/hooks/use-mobile"
import { cn } from "@/lib/utils"

// French 24 h date-time picker, independent of the browser locale. Wall-clock
// values are read and written in `timeZone` (Europe/Paris), whatever the
// device zone is. The value is an ISO instant ("2026-12-04T13:30:00.000Z"), or
// a date-only "2026-12-04" when `allDay` is on.

export const DATE_TIME_FIELD_TIME_ZONE = "Europe/Paris"

const LABELS = {
  today: "Aujourd'hui",
  tomorrow: "Demain",
  nextWeek: "Semaine prochaine",
  allDay: "Toute la journée",
  hour: "Heure",
  minute: "Minute",
  pick: "Choisir une date",
  previousMonth: "Mois précédent",
  nextMonth: "Mois suivant",
  done: "Valider",
  clear: "Effacer",
}

type Parts = { y: number; m: number; d: number; h: number; min: number }

const partsFormatters = new Map<string, Intl.DateTimeFormat>()
function formatterFor(timeZone: string) {
  let f = partsFormatters.get(timeZone)
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
    })
    partsFormatters.set(timeZone, f)
  }
  return f
}

export function instantToParts(ms: number, timeZone: string): Parts {
  const get: Record<string, number> = {}
  for (const p of formatterFor(timeZone).formatToParts(ms)) {
    if (p.type !== "literal") get[p.type] = Number(p.value)
  }
  return { y: get.year, m: get.month, d: get.day, h: get.hour, min: get.minute }
}

export function partsToInstant(p: Parts, timeZone: string): number {
  const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.h, p.min)
  let guess = asUtc
  // Two passes settle the offset, including across a DST change.
  for (let i = 0; i < 2; i++) {
    const w = instantToParts(guess, timeZone)
    guess += asUtc - Date.UTC(w.y, w.m - 1, w.d, w.h, w.min)
  }
  return guess
}

const pad = (n: number) => String(n).padStart(2, "0")
const dateOnly = (p: Pick<Parts, "y" | "m" | "d">) =>
  `${p.y}-${pad(p.m)}-${pad(p.d)}`

function parseValue(value: string | null | undefined, timeZone: string) {
  if (!value) return null
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (m) return { y: +m[1], m: +m[2], d: +m[3], h: 0, min: 0 }
  const ms = Date.parse(value)
  return Number.isNaN(ms) ? null : instantToParts(ms, timeZone)
}

export function formatDateTimeFr(
  value: string,
  allDay = false,
  timeZone = DATE_TIME_FIELD_TIME_ZONE
) {
  const p = parseValue(value, timeZone)
  if (!p) return ""
  const date = new Intl.DateTimeFormat("fr-FR", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(Date.UTC(p.y, p.m - 1, p.d))
  return allDay ? date : `${date}, ${pad(p.h)}:${pad(p.min)}`
}

const addDays = (p: Parts, n: number): Parts => {
  const t = new Date(Date.UTC(p.y, p.m - 1, p.d + n))
  return {
    ...p,
    y: t.getUTCFullYear(),
    m: t.getUTCMonth() + 1,
    d: t.getUTCDate(),
  }
}

const monthTitle = (y: number, m: number) =>
  new Intl.DateTimeFormat("fr-FR", {
    timeZone: "UTC",
    month: "long",
    year: "numeric",
  }).format(Date.UTC(y, m - 1, 1))

const WEEKDAYS = ["lun.", "mar.", "mer.", "jeu.", "ven.", "sam.", "dim."]

type DateTimeFieldProps = {
  value: string | null | undefined
  onChange: (value: string | null) => void
  allDay?: boolean
  onAllDayChange?: (allDay: boolean) => void
  /** Now, injectable for tests. */
  now?: () => number
  timeZone?: string
  className?: string
  id?: string
  disabled?: boolean
  "aria-label"?: string
}

const cell =
  "inline-flex h-11 min-w-11 items-center justify-center rounded-md text-base md:h-9 md:min-w-9 md:text-sm"

function DateTimeFieldPanel({
  value,
  onChange,
  allDay,
  onAllDayChange,
  now,
  timeZone,
}: Required<Pick<DateTimeFieldProps, "allDay" | "now" | "timeZone">> &
  Pick<DateTimeFieldProps, "value" | "onChange" | "onAllDayChange">) {
  const current = parseValue(value, timeZone)
  const today = instantToParts(now(), timeZone)
  const [view, setView] = React.useState({
    y: (current ?? today).y,
    m: (current ?? today).m,
  })

  const emit = (p: Parts, allDayNow = allDay) =>
    onChange(
      allDayNow
        ? dateOnly(p)
        : new Date(partsToInstant(p, timeZone)).toISOString()
    )

  const base = current ?? { ...today, h: 9, min: 0 }
  const chips: [string, number][] = [
    [LABELS.today, 0],
    [LABELS.tomorrow, 1],
    [LABELS.nextWeek, 7],
  ]

  const first = new Date(Date.UTC(view.y, view.m - 1, 1))
  const lead = (first.getUTCDay() + 6) % 7
  const days = new Date(Date.UTC(view.y, view.m, 0)).getUTCDate()
  const shiftMonth = (n: number) => {
    const t = new Date(Date.UTC(view.y, view.m - 1 + n, 1))
    setView({ y: t.getUTCFullYear(), m: t.getUTCMonth() + 1 })
  }
  const minutes = Array.from({ length: 12 }, (_, i) => i * 5)
  if (current && !minutes.includes(current.min)) minutes.push(current.min)
  minutes.sort((a, b) => a - b)
  const selectClass =
    "h-11 rounded-md border border-input bg-transparent px-2 text-base md:h-9 md:text-sm"

  return (
    <div className="flex flex-col gap-3 p-1" data-slot="date-time-field-panel">
      <div className="flex flex-wrap gap-2">
        {chips.map(([label, n]) => (
          <Button
            key={label}
            type="button"
            variant="outline"
            className="h-11 md:h-9"
            onClick={() =>
              emit({ ...addDays(today, n), h: base.h, min: base.min })
            }
          >
            {label}
          </Button>
        ))}
      </div>
      <div className="flex items-center justify-between">
        <Button
          type="button"
          variant="ghost"
          className="h-11 w-11 md:h-9 md:w-9"
          aria-label={LABELS.previousMonth}
          onClick={() => shiftMonth(-1)}
        >
          ‹
        </Button>
        <span className="font-medium capitalize" aria-live="polite">
          {monthTitle(view.y, view.m)}
        </span>
        <Button
          type="button"
          variant="ghost"
          className="h-11 w-11 md:h-9 md:w-9"
          aria-label={LABELS.nextMonth}
          onClick={() => shiftMonth(1)}
        >
          ›
        </Button>
      </div>
      <div className="grid grid-cols-7 justify-items-center gap-y-1">
        {WEEKDAYS.map((w) => (
          <span key={w} className="text-xs text-muted-foreground">
            {w}
          </span>
        ))}
        {Array.from({ length: lead }, (_, i) => (
          <span key={`b${i}`} />
        ))}
        {Array.from({ length: days }, (_, i) => {
          const d = i + 1
          const selected =
            current?.y === view.y && current.m === view.m && current.d === d
          const label = new Intl.DateTimeFormat("fr-FR", {
            timeZone: "UTC",
            weekday: "long",
            day: "numeric",
            month: "long",
            year: "numeric",
          }).format(Date.UTC(view.y, view.m - 1, d))
          return (
            <button
              key={d}
              type="button"
              aria-label={label}
              aria-pressed={selected}
              data-day={d}
              className={cn(
                cell,
                "hover:bg-accent",
                selected &&
                  "bg-primary text-primary-foreground hover:bg-primary"
              )}
              onClick={() =>
                emit({ y: view.y, m: view.m, d, h: base.h, min: base.min })
              }
            >
              {d}
            </button>
          )
        })}
      </div>
      {!allDay && (
        <div className="flex items-center gap-2">
          <select
            aria-label={LABELS.hour}
            className={selectClass}
            value={base.h}
            onChange={(e) => emit({ ...base, h: Number(e.target.value) })}
          >
            {Array.from({ length: 24 }, (_, h) => (
              <option key={h} value={h}>
                {pad(h)}
              </option>
            ))}
          </select>
          <span aria-hidden>:</span>
          <select
            aria-label={LABELS.minute}
            className={selectClass}
            value={base.min}
            onChange={(e) => emit({ ...base, min: Number(e.target.value) })}
          >
            {minutes.map((m) => (
              <option key={m} value={m}>
                {pad(m)}
              </option>
            ))}
          </select>
        </div>
      )}
      {onAllDayChange && (
        <label className="flex min-h-11 items-center justify-between gap-3">
          <span>{LABELS.allDay}</span>
          <Switch
            checked={allDay}
            onCheckedChange={(checked) => {
              onAllDayChange(checked)
              if (current) emit(current, checked)
            }}
          />
        </label>
      )}
    </div>
  )
}

function DateTimeField({
  value,
  onChange,
  allDay = false,
  onAllDayChange,
  now = Date.now,
  timeZone = DATE_TIME_FIELD_TIME_ZONE,
  className,
  id,
  disabled,
  "aria-label": ariaLabel,
}: DateTimeFieldProps) {
  const isMobile = useIsMobile()
  const [open, setOpen] = React.useState(false)
  const text = value ? formatDateTimeFr(value, allDay, timeZone) : ""
  const trigger = (
    <Button
      id={id}
      type="button"
      variant="outline"
      disabled={disabled}
      aria-label={ariaLabel}
      data-slot="date-time-field"
      className={cn(
        "h-11 w-full justify-start text-base font-normal md:h-9 md:text-sm",
        !text && "text-muted-foreground",
        className
      )}
    >
      {text || LABELS.pick}
    </Button>
  )
  const panel = (
    <DateTimeFieldPanel
      value={value}
      onChange={onChange}
      allDay={allDay}
      onAllDayChange={onAllDayChange}
      now={now}
      timeZone={timeZone}
    />
  )

  if (isMobile) {
    return (
      <>
        {React.cloneElement(trigger, { onClick: () => setOpen(true) })}
        <Drawer open={open} onOpenChange={setOpen}>
          <DrawerContent>
            <DrawerHeader>
              <DrawerTitle>{LABELS.pick}</DrawerTitle>
            </DrawerHeader>
            <div className="overflow-y-auto p-4">{panel}</div>
            <div className="p-4 pt-0">
              <Button
                type="button"
                className="h-11 w-full"
                onClick={() => setOpen(false)}
              >
                {LABELS.done}
              </Button>
            </div>
          </DrawerContent>
        </Drawer>
      </>
    )
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={trigger} />
      <PopoverContent className="w-80">{panel}</PopoverContent>
    </Popover>
  )
}

export { DateTimeField }
export type { DateTimeFieldProps }
