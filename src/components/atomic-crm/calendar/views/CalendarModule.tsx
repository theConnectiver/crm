import { useLocale, useTranslate } from "ra-core";
import { useEffect, useId, useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import {
  useCalendarApi,
  type CalendarAccount,
  type CalendarInfo,
} from "./calendarApi";
import type { ViewContext } from "./viewContext";
import { segmentsByDay } from "./layout";
import { ListView } from "./ListView";
import { MonthView } from "./MonthView";
import { expandEvent, type CalendarEvent } from "./recurrence";
import { TimeGridView } from "./TimeGridView";
import { dayRange, listRange, monthRange, weekRange } from "./ranges";
import {
  addDays,
  dayKey,
  fieldsIn,
  instantAt,
  naiveMs,
  parseDayKey,
} from "./zonedTime";

type View = "month" | "list" | "week" | "day";
const VIEWS: View[] = ["month", "list", "week", "day"];
const PALETTE = [
  "#2563eb",
  "#c2410c",
  "#15803d",
  "#9333ea",
  "#be123c",
  "#0e7490",
];

const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const zoneChoices = (current: string): string[] => {
  const all =
    typeof Intl.supportedValuesOf === "function"
      ? Intl.supportedValuesOf("timeZone")
      : [];
  return ["UTC", current, ...all].filter(
    (name, index, list) => list.indexOf(name) === index,
  );
};

const rangeOf = (view: View, anchor: string) =>
  view === "month"
    ? monthRange(anchor)
    : view === "list"
      ? listRange(anchor)
      : view === "week"
        ? weekRange(anchor)
        : dayRange(anchor);

const shift = (view: View, anchor: string, direction: -1 | 1): string => {
  if (view === "week") return addDays(anchor, 7 * direction);
  if (view === "day") return addDays(anchor, direction);
  const date = new Date(naiveMs(parseDayKey(`${anchor.slice(0, 8)}01`)));
  date.setUTCMonth(date.getUTCMonth() + direction);
  return date.toISOString().slice(0, 10);
};

type Loaded =
  | { state: "loading" }
  | { state: "error" }
  | { state: "ready"; calendars: CalendarInfo[]; events: CalendarEvent[] };

/**
 * Calendar views of one account: month, list, week and day. The server returns
 * stored events; recurrence and time zones are worked out here.
 */
export const CalendarModule = ({ initialDay }: { initialDay?: string }) => {
  const translate = useTranslate();
  const locale = useLocale() || "fr";
  const api = useCalendarApi();
  const [zone, setZone] = useState(browserZone);
  const [view, setView] = useState<View>("month");
  const [anchor, setAnchor] = useState(
    () => initialDay ?? dayKey(fieldsIn(Date.now(), browserZone())),
  );
  const [accounts, setAccounts] = useState<CalendarAccount[] | null>(null);
  const [accountId, setAccountId] = useState<string | null>(null);
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const [loaded, setLoaded] = useState<Loaded>({ state: "loading" });
  const accountLabel = useId();
  const zoneLabel = useId();

  const range = rangeOf(view, anchor);
  const loadUntil = addDays(range.to, 2);

  useEffect(() => {
    let live = true;
    api
      .listAccounts()
      .then((list) => {
        if (!live) return;
        setAccounts(list);
        setAccountId((current) => current ?? list[0]?.accountId ?? null);
      })
      .catch(() => live && setLoaded({ state: "error" }));
    return () => {
      live = false;
    };
  }, [api]);

  useEffect(() => {
    if (!accountId) return;
    let live = true;
    Promise.all([
      api.listCalendars(accountId),
      api.listEventsBefore(accountId, `${loadUntil}T00:00:00Z`),
    ])
      .then(([calendars, events]) => {
        if (live) setLoaded({ state: "ready", calendars, events });
      })
      .catch(() => live && setLoaded({ state: "error" }));
    return () => {
      live = false;
    };
  }, [api, accountId, loadUntil]);

  const ready = loaded.state === "ready" ? loaded : null;
  const colors = useMemo(() => {
    const map: Record<string, string> = {};
    ready?.calendars.forEach((calendar, index) => {
      map[calendar.id] = calendar.color || PALETTE[index % PALETTE.length]!;
    });
    return map;
  }, [ready]);

  const byDay = useMemo(() => {
    if (!ready) return new Map();
    const from = instantAt(parseDayKey(range.from), zone);
    const to = instantAt(parseDayKey(range.to), zone);
    const shown = ready.events.flatMap((event) =>
      expandEvent(event, from, to, zone),
    );
    return segmentsByDay(
      shown.filter((occ) => !hidden.has(occ.calendarId)),
      zone,
    );
  }, [ready, hidden, zone, range.from, range.to]);

  const ctx: ViewContext = { zone, locale, colors };
  const today = dayKey(fieldsIn(Date.now(), zone));
  const title = new Intl.DateTimeFormat(locale, {
    timeZone: "UTC",
    ...(view === "day"
      ? { dateStyle: "full" }
      : view === "week"
        ? { day: "numeric", month: "short", year: "numeric" }
        : { month: "long", year: "numeric" }),
  }).format(naiveMs(parseDayKey(view === "week" ? range.from : anchor)));
  const weekDays = Array.from({ length: 7 }, (_, i) => addDays(range.from, i));

  const move = (direction: -1 | 1) => setAnchor(shift(view, anchor, direction));
  const button =
    "px-2 py-1 text-sm outline-none hover:underline focus-visible:underline";

  if (accounts?.length === 0) {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        {translate("crm.calendar.no_account")}
      </p>
    );
  }

  return (
    <div className="rounded-lg border focus-within:ring-2 focus-within:ring-ring">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b p-3">
        <div className="flex items-center">
          <button type="button" className={button} onClick={() => move(-1)}>
            {translate("crm.calendar.previous")}
          </button>
          <button
            type="button"
            className={button}
            onClick={() => setAnchor(today)}
          >
            {translate("crm.calendar.today")}
          </button>
          <button type="button" className={button} onClick={() => move(1)}>
            {translate("crm.calendar.next")}
          </button>
        </div>
        <h2 aria-live="polite" className="text-lg font-semibold capitalize">
          {title}
        </h2>
        <div
          role="group"
          aria-label={translate("crm.calendar.views")}
          className="flex"
        >
          {VIEWS.map((name) => (
            <button
              key={name}
              type="button"
              aria-pressed={view === name}
              className={cn(
                button,
                "aria-pressed:font-bold aria-pressed:underline",
              )}
              onClick={() => setView(name)}
            >
              {translate(`crm.calendar.view.${name}`)}
            </button>
          ))}
        </div>
        <div className="ml-auto text-sm">
          <label htmlFor={zoneLabel}>
            {translate("crm.calendar.time_zone")}
          </label>
          <select
            id={zoneLabel}
            value={zone}
            onChange={(event) => setZone(event.target.value)}
            className="ml-2 bg-transparent text-sm outline-none focus-visible:bg-accent focus-visible:underline"
          >
            {zoneChoices(zone).map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b px-3 py-2 text-sm">
        {accounts && accounts.length > 1 ? (
          <div>
            <label htmlFor={accountLabel}>
              {translate("crm.calendar.account")}
            </label>
            <select
              id={accountLabel}
              value={accountId ?? ""}
              onChange={(event) => setAccountId(event.target.value)}
              className="ml-2 bg-transparent outline-none focus-visible:bg-accent focus-visible:underline"
            >
              {accounts.map((account) => (
                <option key={account.accountId} value={account.accountId}>
                  {account.email}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        <fieldset className="flex flex-wrap items-center gap-x-4">
          <legend className="sr-only">
            {translate("crm.calendar.calendars")}
          </legend>
          {ready?.calendars.map((calendar) => (
            <label
              key={calendar.id}
              className="flex items-center gap-1 has-[:focus-visible]:bg-accent has-[:focus-visible]:underline"
            >
              <input
                type="checkbox"
                checked={!hidden.has(calendar.id)}
                onChange={(event) =>
                  setHidden((current) => {
                    const next = new Set(current);
                    if (event.target.checked) next.delete(calendar.id);
                    else next.add(calendar.id);
                    return next;
                  })
                }
                className="outline-none"
              />
              <span
                aria-hidden="true"
                className="size-2 rounded-full"
                style={{ backgroundColor: colors[calendar.id] }}
              />
              {calendar.name || calendar.id}
            </label>
          ))}
        </fieldset>
      </div>
      {loaded.state === "error" ? (
        <p role="alert" className="p-6 text-sm">
          {translate("crm.calendar.error")}
        </p>
      ) : !ready ? (
        <p role="status" className="p-6 text-sm text-muted-foreground">
          {translate("crm.calendar.loading")}
        </p>
      ) : view === "month" ? (
        <MonthView anchor={anchor} today={today} byDay={byDay} ctx={ctx} />
      ) : view === "list" ? (
        <ListView anchor={anchor} byDay={byDay} ctx={ctx} />
      ) : (
        <TimeGridView
          days={view === "week" ? weekDays : [anchor]}
          today={today}
          byDay={byDay}
          ctx={ctx}
        />
      )}
    </div>
  );
};
