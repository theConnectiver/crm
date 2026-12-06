import { ChevronDown } from "lucide-react";
import { Checkbox } from "../../mail/Checkbox";
import { useGetIdentity, useLocale, useTranslate } from "ra-core";
import { useEffect, useId, useMemo, useState } from "react";
import { Link } from "react-router";
import { IconAction } from "../../misc/IconAction";
import { useUndoableDelete } from "../../misc/undoableDelete";
import { cn } from "@/lib/utils";
import {
  createAppointmentsApi,
  type AppointmentsApi,
} from "../editor/appointmentsApi";
import { NewEventDialog } from "../editor/NewEventDialog";
import {
  useInvitationsApi,
  type InvitationAnswer,
} from "../invitations/invitationsApi";
import { PendingInvitations } from "../invitations/PendingInvitations";
import { pendingInvitations } from "../invitations/pendingInvitations";
import {
  useCalendarApi,
  type CalendarAccount,
  type CalendarInfo,
} from "./calendarApi";
import { readableNames } from "./calendarNames";
import type { MailDragPayload } from "../../mail/dragPayload";
import type { MailSlot } from "../editor/mailEvent";
import {
  useEventFromMail,
  type MailEventApis,
} from "../editor/useEventFromMail";
import { useEventActionsApi } from "./eventActionsApi";
import { EventDetailSheet } from "./EventDetailSheet";
import { toneAt } from "./tones";
import { zoneChoices } from "./zoneChoices";
import type { ViewContext } from "./viewContext";
import { segmentsByDay } from "./layout";
import { ListView } from "./ListView";
import { isMovable } from "./moveRules";
import { MonthView } from "./MonthView";
import { expandEvent, type CalendarEvent, type Occurrence } from "./recurrence";
import { TimeGridView } from "./TimeGridView";
import { useEventMove } from "./useEventMove";
import { dayRange, listRange, monthRange, weekRange } from "./ranges";
import {
  addDays,
  dayKey,
  fieldsIn,
  instantAt,
  naiveMs,
  parseDayKey,
} from "./zonedTime";

const defaultAppointmentsApi = createAppointmentsApi();

type View = "month" | "list" | "week" | "day";
const VIEWS: View[] = ["month", "list", "week", "day"];

const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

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

const tab =
  "h-11 border-b-2 border-transparent px-3 text-sm font-medium text-muted-foreground outline-0 hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring aria-pressed:border-foreground aria-pressed:font-semibold aria-pressed:text-foreground max-md:min-w-0 max-md:px-1";

/**
 * Agenda of one account: "Mes agendas" and the pending invitations on the
 * side; month, list, week and day as tabs. The server returns stored events;
 * recurrence and time zones are worked out here.
 */
export const CalendarModule = ({
  initialDay,
  foundEvent,
  mailApis,
  appointmentsApi = defaultAppointmentsApi,
}: {
  initialDay?: string;
  foundEvent?: string;
  /** Test seam: the clients used to create an event from a dropped mail. */
  mailApis?: MailEventApis;
  /** Test seam: the client that saves a moved or resized event. */
  appointmentsApi?: Pick<AppointmentsApi, "update">;
}) => {
  const translate = useTranslate();
  const locale = useLocale() || "fr";
  const api = useCalendarApi();
  const invitationsApi = useInvitationsApi();
  const [zone, setZone] = useState(browserZone);
  const [view, setView] = useState<View>(foundEvent ? "day" : "month");
  const [anchor, setAnchor] = useState(
    () => initialDay ?? dayKey(fieldsIn(Date.now(), browserZone())),
  );
  const [accounts, setAccounts] = useState<CalendarAccount[] | null>(null);
  const { identity, isPending: identityPending } = useGetIdentity();
  const [chosenAccount, setChosenAccount] = useState<string | null>(null);
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const [loaded, setLoaded] = useState<Loaded>({ state: "loading" });
  const [version, setVersion] = useState(0);
  const [creating, setCreating] = useState(false);
  const [openOcc, setOpenOcc] = useState<Occurrence | null>(null);
  const eventActions = useEventActionsApi();
  const { undoableDelete, isHidden } = useUndoableDelete();
  const accountLabel = useId();
  const zoneLabel = useId();

  const range = rangeOf(view, anchor);
  // A year ahead at least, so that an invitation for next spring is listed
  // whatever month is on screen.
  const horizon = addDays(dayKey(fieldsIn(Date.now(), browserZone())), 366);
  const viewEnd = addDays(range.to, 2);
  const loadUntil = viewEnd > horizon ? viewEnd : horizon;

  useEffect(() => {
    let live = true;
    api
      .listAccounts()
      .then((list) => {
        if (!live) return;
        setAccounts(list);
      })
      .catch(() => live && setLoaded({ state: "error" }));
    return () => {
      live = false;
    };
  }, [api]);

  // The server lists every Stalwart account to the super-admin (CRM user or
  // not), own account first: the account opened first is the signed-in user's own (the identity id is the e-mail),
  // else the first one listed.
  const ownEmail = String(identity?.id ?? "").toLowerCase();
  const defaultAccount =
    accounts && !identityPending
      ? (accounts.find((a) => a.email.toLowerCase() === ownEmail) ??
        accounts[0])
      : undefined;
  const accountId = chosenAccount ?? defaultAccount?.accountId ?? null;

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
  }, [api, accountId, loadUntil, version]);

  const ready = loaded.state === "ready" ? loaded : null;
  // A deleted event leaves every view at once, while its "Annuler" toast is up.
  const shownEvents = useMemo(
    () => (ready ? ready.events.filter((event) => !isHidden(event.id)) : []),
    [ready, isHidden],
  );
  const openEvent = openOcc
    ? shownEvents.find((event) => event.id === openOcc.eventId)
    : undefined;
  const names = useMemo(
    () =>
      readableNames(
        ready?.calendars ?? [],
        translate("crm.calendar.default_calendar"),
      ),
    // `translate` changes with the language only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ready, locale],
  );
  const tones = useMemo(
    () =>
      Object.fromEntries(
        (ready?.calendars ?? []).map((calendar, index) => [
          calendar.id,
          toneAt(index),
        ]),
      ),
    [ready],
  );

  const byDay = useMemo(() => {
    if (!ready) return new Map();
    const from = instantAt(parseDayKey(range.from), zone);
    const to = instantAt(parseDayKey(range.to), zone);
    const shown = shownEvents.flatMap((event) =>
      expandEvent(event, from, to, zone),
    );
    return segmentsByDay(
      shown.filter((occ) => !hidden.has(occ.calendarId)),
      zone,
    );
  }, [ready, shownEvents, hidden, zone, range.from, range.to]);

  const email = accounts?.find((a) => a.accountId === accountId)?.email ?? "";
  const invitations = useMemo(
    () => pendingInvitations(shownEvents, email, zone),
    [shownEvents, email, zone],
  );

  const answer = async (eventId: string, status: InvitationAnswer) => {
    if (!accountId) return;
    const changed = await invitationsApi.answer(accountId, eventId, status);
    setLoaded((current) =>
      current.state === "ready"
        ? {
            ...current,
            events: current.events.map((event) =>
              event.id === eventId ? { ...event, ...changed } : event,
            ),
          }
        : current,
    );
  };

  // A drag in the week and day grids rewrites the event in the loaded list at
  // once; the PATCH and the "Annuler" toast are in the hook.
  const eventsById = useMemo(
    () => new Map(shownEvents.map((event) => [event.id, event])),
    [shownEvents],
  );
  const moveEvent = useEventMove({
    accountId,
    zone,
    api: appointmentsApi,
    onChange: (eventId, times) =>
      setLoaded((current) =>
        current.state === "ready"
          ? {
              ...current,
              events: current.events.map((event) =>
                event.id === eventId ? { ...event, ...times } : event,
              ),
            }
          : current,
      ),
  });

  // Opens the detail sheet on the first start of a pending invitation.
  const openInvitation = (eventId: string) => {
    const invitation = invitations.find((item) => item.eventId === eventId);
    const event = shownEvents.find((item) => item.id === eventId);
    if (!invitation || !event) return;
    const found = expandEvent(
      event,
      invitation.startMs - 1,
      invitation.startMs + 1,
      zone,
    );
    const occurrence =
      found.find((item) => item.startMs === invitation.startMs) ?? found[0];
    if (occurrence) setOpenOcc(occurrence);
  };

  // The event goes at once; the DELETE is sent when the "Annuler" toast expires.
  const removeEvent = (eventId: string, title: string) => {
    if (!accountId) return;
    undoableDelete({
      id: eventId,
      message: translate("crm.calendar.detail.deleted", { title }),
      run: async () => {
        await eventActions.deleteEvent(accountId, eventId);
        setVersion((v) => v + 1);
      },
    });
  };

  // A mail dropped on a day: the event goes in this agenda's account, the mail is read in the account named by the drag.
  const createFromMail = useEventFromMail({
    zone,
    apis: mailApis,
    onChanged: () => setVersion((v) => v + 1),
  });
  const dropMail = (payload: MailDragPayload, slot: MailSlot) => {
    const message = payload.messages[0];
    if (!accountId || !message) return;
    void createFromMail(
      {
        mailAccountId: payload.accountId,
        messageId: message.id,
        eventAccountId: accountId,
      },
      slot,
    );
  };

  const ctx: ViewContext = { zone, locale, tones, foundEvent };
  const today = dayKey(fieldsIn(Date.now(), zone));
  const titleFormat = (options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(locale, { timeZone: "UTC", ...options });
  const dayMs = (key: string) => naiveMs(parseDayKey(key));
  const title =
    view === "week"
      ? titleFormat({
          day: "numeric",
          month: "short",
          year: "numeric",
        }).formatRange(dayMs(range.from), dayMs(addDays(range.from, 6)))
      : titleFormat(
          view === "day"
            ? { dateStyle: "full" }
            : { month: "long", year: "numeric" },
        ).format(dayMs(anchor));
  const weekDays = Array.from({ length: 7 }, (_, i) => addDays(range.from, i));

  const move = (direction: -1 | 1) => setAnchor(shift(view, anchor, direction));
  const openDay = (day: string) => {
    setAnchor(day);
    setView("day");
  };
  const select =
    "h-10 w-full appearance-none rounded-md border border-input bg-transparent py-2 pr-8 pl-3 text-sm outline-0 focus-visible:outline-2 focus-visible:outline-ring max-md:h-11";

  if (accounts?.length === 0) {
    return (
      <p
        role="status"
        className="py-10 text-center text-[13px] text-muted-foreground"
      >
        {translate("crm.calendar.no_account")}
      </p>
    );
  }

  return (
    <div className="flex flex-wrap gap-x-6 gap-y-4">
      <h1 className="sr-only">{translate("crm.calendar.title")}</h1>
      <aside
        aria-label={translate("crm.calendar.sidebar")}
        className="flex flex-[0_0_17rem] flex-col gap-4 border-r pr-6 max-md:order-2 max-md:flex-[1_1_100%] max-md:border-t max-md:border-r-0 max-md:pr-0 max-md:pt-4"
      >
        {accounts && accounts.length > 1 ? (
          <div className="flex flex-col gap-1 text-xs">
            <label htmlFor={accountLabel} className="font-semibold">
              {translate("crm.calendar.account")}
            </label>
            <span className="relative block">
              <select
                id={accountLabel}
                value={accountId ?? ""}
                onChange={(event) => setChosenAccount(event.target.value)}
                className={select}
              >
                {accounts.map((account) => (
                  <option key={account.accountId} value={account.accountId}>
                    {account.email}
                  </option>
                ))}
              </select>
              <ChevronDown
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 right-2 size-4 -translate-y-1/2 text-muted-foreground"
              />
            </span>
          </div>
        ) : null}
        <div className="flex flex-col gap-1 text-xs">
          <label htmlFor={zoneLabel} className="font-semibold">
            {translate("crm.calendar.time_zone")}
          </label>
          <span className="relative block">
            <select
              id={zoneLabel}
              value={zone}
              onChange={(event) => setZone(event.target.value)}
              className={select}
            >
              {zoneChoices(zone, locale).map(({ value, label }) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            <ChevronDown
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 right-2 size-4 -translate-y-1/2 text-muted-foreground"
            />
          </span>
        </div>
        <fieldset className="flex flex-col">
          <legend className="mb-1 text-xs font-semibold">
            {translate("crm.calendar.my_calendars")}
          </legend>
          {ready?.calendars.map((calendar) => (
            <label
              key={calendar.id}
              className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm has-[:focus-visible]:underline"
            >
              <Checkbox
                checked={!hidden.has(calendar.id)}
                onChange={(event) =>
                  setHidden((current) => {
                    const next = new Set(current);
                    if (event.target.checked) next.delete(calendar.id);
                    else next.add(calendar.id);
                    return next;
                  })
                }
              />
              <span
                aria-hidden="true"
                className={cn(
                  "size-2.5 shrink-0 rounded-full",
                  tones[calendar.id]?.dot,
                )}
              />
              <span className="min-w-0 flex-1 truncate">
                {names[calendar.id]}
              </span>
            </label>
          ))}
        </fieldset>
        <PendingInvitations
          invitations={invitations}
          locale={locale}
          zone={zone}
          onAnswer={answer}
          onOpen={openInvitation}
        />
        <p className="border-t pt-4 text-xs text-muted-foreground">
          {translate("crm.calendar.sync_note")}{" "}
          <Link
            to="/devices"
            className="text-link underline-offset-2 hover:underline max-md:inline-flex max-md:min-h-11 max-md:items-center"
          >
            {translate("crm.calendar.sync_link")}
          </Link>
          .
        </p>
      </aside>

      <section
        aria-label={translate("crm.calendar.title")}
        className="flex min-w-0 flex-[1_1_32rem] flex-col gap-3.5"
      >
        <div className="grid grid-cols-[minmax(0,1fr)_auto_2.75rem] items-center gap-x-3 gap-y-2 [grid-template-areas:'title_nav_nav'_'tabs_tabs_add'] md:flex md:flex-wrap md:gap-x-2">
          <h2
            aria-live="polite"
            className="text-lg leading-tight font-semibold [grid-area:title] first-letter:uppercase md:order-2 md:ml-2 md:text-[22px]"
          >
            {title}
          </h2>
          <div className="flex items-center gap-2 justify-self-end [grid-area:nav] md:order-1">
            <IconAction
              action="previousPeriod"
              label={translate("crm.calendar.previous")}
              onClick={() => move(-1)}
            />
            <IconAction
              action="today"
              label={translate("crm.calendar.today")}
              onClick={() => setAnchor(today)}
            />
            <IconAction
              action="nextPeriod"
              label={translate("crm.calendar.next")}
              onClick={() => move(1)}
            />
          </div>
          <div
            role="group"
            aria-label={translate("crm.calendar.views")}
            className="grid min-w-0 grid-cols-[repeat(4,minmax(0,1fr))] [grid-area:tabs] md:order-3 md:ml-auto md:flex"
          >
            {VIEWS.map((name) => (
              <button
                key={name}
                type="button"
                aria-pressed={view === name}
                className={tab}
                onClick={() => setView(name)}
              >
                {translate(`crm.calendar.view.${name}`)}
              </button>
            ))}
          </div>
          <IconAction
            action="newEvent"
            variant="default"
            label={translate("crm.calendar.new_event")}
            disabled={!accountId}
            onClick={() => setCreating(true)}
            className="[grid-area:add] md:order-4 md:ml-3"
          />
        </div>
        {loaded.state === "error" ? (
          <p role="alert" className="py-10 text-center text-[13px]">
            {translate("crm.calendar.error")}
          </p>
        ) : !ready ? (
          <p
            role="status"
            className="py-10 text-center text-[13px] text-muted-foreground"
          >
            {translate("crm.calendar.loading")}
          </p>
        ) : view === "month" ? (
          <MonthView
            anchor={anchor}
            today={today}
            byDay={byDay}
            ctx={ctx}
            onOpenDay={openDay}
            onOpenEvent={setOpenOcc}
            onDropMail={dropMail}
          />
        ) : view === "list" ? (
          <ListView
            anchor={anchor}
            byDay={byDay}
            ctx={ctx}
            onOpenEvent={setOpenOcc}
          />
        ) : (
          <TimeGridView
            days={view === "week" ? weekDays : [anchor]}
            today={today}
            byDay={byDay}
            ctx={ctx}
            onOpenDay={view === "week" ? openDay : undefined}
            onOpenEvent={setOpenOcc}
            onDropMail={dropMail}
            movable={(occ) =>
              isMovable(eventsById.get(occ.eventId), occ, email, zone)
            }
            onMoveEvent={(occ, next) => {
              const event = eventsById.get(occ.eventId);
              if (event) void moveEvent(occ, event, next);
            }}
          />
        )}
      </section>

      {openOcc && openEvent && accountId ? (
        <EventDetailSheet
          occurrence={openOcc}
          event={openEvent}
          ctx={ctx}
          calendarName={names[openOcc.calendarId] ?? ""}
          accountId={accountId}
          accountEmail={email}
          onClose={() => setOpenOcc(null)}
          onAnswer={answer}
          onDelete={removeEvent}
          onSaved={() => setVersion((v) => v + 1)}
        />
      ) : null}

      {accountId ? (
        <NewEventDialog
          accountId={accountId}
          open={creating}
          onOpenChange={setCreating}
          onSaved={() => setVersion((v) => v + 1)}
        />
      ) : null}
    </div>
  );
};
