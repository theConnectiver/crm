"use client"

import * as React from "react"
import { useTranslate } from "ra-core"

import { IconAction } from "@/components/atomic-crm/misc/IconAction"
import { Button } from "@/components/ui/button"
import { ChipGrid } from "@/components/ui/date-time-chip-grid"
import {
  instantToParts,
  partsToInstant,
  wallTimeExists,
  type Parts,
} from "@/components/ui/date-time-zone"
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

export { instantToParts, partsToInstant, wallTimeExists }

/**
 * French 24 h date-time picker, independent of the browser locale. Wall-clock
 * values are read and written in `timeZone` (Europe/Paris), whatever the
 * device zone is. Daylight saving: see `date-time-zone.ts` (nonexistent hours
 * are disabled, an ambiguous hour resolves to its first occurrence).
 *
 * Value contract:
 * - `allDay` false: an ISO instant, e.g. "2026-12-04T13:30:00.000Z".
 * - `allDay` true: a date-only string "YYYY-MM-DD" (the day in `timeZone`).
 *
 * Toggling all-day on keeps the day and drops the time (remembered by the
 * field); toggling it off restores the remembered time, or 09:00 in
 * `timeZone` when there is none.
 *
 * Texts and weekday names come from the `crm.datetime.*` messages
 * (`providers/commons/messages/datetime.{fr,en}.ts`), read with `useTranslate`.
 */
export const DATE_TIME_FIELD_TIME_ZONE = "Europe/Paris"
const DEFAULT_LOCALE = "fr-FR"
const DEFAULT_TIME = { h: 9, min: 0 }
const WEEKDAY_KEYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]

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

const utcFormat = (
  locale: string,
  options: Intl.DateTimeFormatOptions,
  p: Pick<Parts, "y" | "m" | "d">
) =>
  new Intl.DateTimeFormat(locale, { timeZone: "UTC", ...options }).format(
    Date.UTC(p.y, p.m - 1, p.d)
  )

export function formatDateTimeFr(
  value: string,
  allDay = false,
  timeZone = DATE_TIME_FIELD_TIME_ZONE,
  locale = DEFAULT_LOCALE
) {
  const p = parseValue(value, timeZone)
  if (!p) return ""
  const date = utcFormat(
    locale,
    { day: "numeric", month: "short", year: "numeric" },
    p
  )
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

type DateTimeFieldProps = {
  /** ISO instant, or "YYYY-MM-DD" when `allDay` is true. */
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

type RememberedTime = React.MutableRefObject<{ h: number; min: number } | null>

function DateTimeFieldPanel({
  value,
  onChange,
  allDay,
  onAllDayChange,
  now,
  timeZone,
  remembered,
}: Required<Pick<DateTimeFieldProps, "allDay" | "now" | "timeZone">> &
  Pick<DateTimeFieldProps, "value" | "onChange" | "onAllDayChange"> & {
    remembered: RememberedTime
  }) {
  const translate = useTranslate()
  const t = (key: string) => translate(`crm.datetime.${key}`)
  const locale = translate("crm.datetime.locale")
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

  const base = current ?? { ...today, ...DEFAULT_TIME }
  const sameDay = (p: Pick<Parts, "y" | "m" | "d">) =>
    current?.y === p.y && current.m === p.m && current.d === p.d
  const quick: [string, number][] = [
    [t("today"), 0],
    [t("tomorrow"), 1],
    [t("next_week"), 7],
  ]

  const lead = (new Date(Date.UTC(view.y, view.m - 1, 1)).getUTCDay() + 6) % 7
  const days = new Date(Date.UTC(view.y, view.m, 0)).getUTCDate()
  const shiftMonth = (n: number) => {
    const d = new Date(Date.UTC(view.y, view.m - 1 + n, 1))
    setView({ y: d.getUTCFullYear(), m: d.getUTCMonth() + 1 })
  }
  const minutes = Array.from({ length: 12 }, (_, i) => i * 5)
  if (current && !minutes.includes(current.min)) minutes.push(current.min)
  minutes.sort((a, b) => a - b)

  const toggleAllDay = (checked: boolean) => {
    onAllDayChange?.(checked)
    if (!current) return
    if (checked) {
      if (!allDay) remembered.current = { h: current.h, min: current.min }
      emit(current, true)
    } else {
      emit({ ...current, ...(remembered.current ?? DEFAULT_TIME) }, false)
    }
  }

  return (
    <div className="flex flex-col gap-3 p-1" data-slot="date-time-field-panel">
      <div className="flex flex-wrap items-center gap-2">
        {quick.map(([label, n]) => {
          const target = addDays(today, n)
          return (
            <Button
              key={label}
              type="button"
              variant="outline"
              className="h-11 md:h-9"
              aria-pressed={sameDay(target)}
              onClick={() => emit({ ...target, h: base.h, min: base.min })}
            >
              {label}
            </Button>
          )
        })}
        {value && (
          <IconAction
            action="clearDate"
            label={t("clear")}
            className="ml-auto"
            onClick={() => onChange(null)}
          />
        )}
      </div>
      <div className="flex items-center justify-between">
        <IconAction
          action="previousMonth"
          label={t("previous_month")}
          onClick={() => shiftMonth(-1)}
        />
        <span className="font-medium capitalize" aria-live="polite">
          {utcFormat(
            locale,
            { month: "long", year: "numeric" },
            { y: view.y, m: view.m, d: 1 }
          )}
        </span>
        <IconAction
          action="nextMonth"
          label={t("next_month")}
          onClick={() => shiftMonth(1)}
        />
      </div>
      <div className="grid grid-cols-7 justify-items-center" aria-hidden>
        {WEEKDAY_KEYS.map((k) => (
          <span key={k} className="text-xs text-muted-foreground">
            {t(`weekdays.${k}`)}
          </span>
        ))}
      </div>
      <ChipGrid
        label={t("calendar")}
        columns={7}
        lead={lead}
        chipClassName="md:h-9 md:w-9 md:text-sm"
        chips={Array.from({ length: days }, (_, i) => {
          const d = i + 1
          const day = { y: view.y, m: view.m, d }
          return {
            key: d,
            label: d,
            ariaLabel: utcFormat(
              locale,
              {
                weekday: "long",
                day: "numeric",
                month: "long",
                year: "numeric",
              },
              day
            ),
            pressed: sameDay(day),
            onPick: () => emit({ ...day, h: base.h, min: base.min }),
          }
        })}
      />
      {!allDay && (
        <>
          <ChipGrid
            label={t("hour")}
            columns={6}
            chips={Array.from({ length: 24 }, (_, h) => ({
              key: h,
              label: pad(h),
              pressed: current?.h === h,
              disabled: !wallTimeExists({ ...base, h, min: 0 }, timeZone),
              onPick: () => emit({ ...base, h }),
            }))}
          />
          <ChipGrid
            label={t("minute")}
            columns={6}
            chips={minutes.map((min) => ({
              key: min,
              label: pad(min),
              pressed: current?.min === min,
              onPick: () => emit({ ...base, min }),
            }))}
          />
        </>
      )}
      {onAllDayChange && (
        <label className="flex min-h-11 items-center justify-between gap-3">
          <span>{t("all_day")}</span>
          <Switch checked={allDay} onCheckedChange={toggleAllDay} />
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
  const translate = useTranslate()
  const isMobile = useIsMobile()
  const [open, setOpen] = React.useState(false)
  const remembered: RememberedTime = React.useRef(null)
  const text = value
    ? formatDateTimeFr(
        value,
        allDay,
        timeZone,
        translate("crm.datetime.locale")
      )
    : ""
  const pick = translate("crm.datetime.pick")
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
      {text || pick}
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
      remembered={remembered}
    />
  )

  if (isMobile) {
    return (
      <>
        {React.cloneElement(trigger, { onClick: () => setOpen(true) })}
        <Drawer open={open} onOpenChange={setOpen}>
          <DrawerContent>
            <DrawerHeader>
              <DrawerTitle>{pick}</DrawerTitle>
            </DrawerHeader>
            <div className="overflow-y-auto p-4">{panel}</div>
            <div className="p-4 pt-0">
              <IconAction
                action="confirm"
                label={translate("crm.datetime.done")}
                variant="default"
                className="h-11 w-full"
                onClick={() => setOpen(false)}
              />
            </div>
          </DrawerContent>
        </Drawer>
      </>
    )
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={trigger} />
      <PopoverContent className="w-80" role="dialog" aria-label={pick}>
        {panel}
      </PopoverContent>
    </Popover>
  )
}

export { DateTimeField }
export type { DateTimeFieldProps }
