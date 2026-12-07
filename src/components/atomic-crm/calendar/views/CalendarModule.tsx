import { useGetIdentity, useLocale, useTranslate } from "ra-core";
import { useEffect, useMemo, useState } from "react";
import { CalendarDays } from "lucide-react";
import { Link } from "react-router";
import { EmptyState } from "../../misc/EmptyState";
import { ErrorState } from "../../misc/ErrorState";
import { IconAction } from "../../misc/IconAction";
import { useUndoableDelete } from "../../misc/undoableDelete";
import {
  createAppointmentsApi,
  type AppointmentsApi,
} from "../editor/appointmentsApi";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import type { DefaultRange } from "../editor/appointmentForm";
import { NewEventDialog } from "../editor/NewEventDialog";
import {
  useInvitationsApi,
  type InvitationAnswer,
} from "../invitations/invitationsApi";
import { PendingInvitations } from "../invitations/PendingInvitations";
import { pendingInvitations } from "../invitations/pendingInvitations";
import { CalendarPills } from "./CalendarPills";
import { MiniMonth } from "./MiniMonth";
import { SideSelect } from "./SideSelect";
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
import { isoOf, toInstant } from "./dragMath";
import { isMovable } from "./moveRules";
import { MonthView } from "./MonthView";
import { expandEvent, type CalendarEvent, type Occurrence } from "./recurrence";
import { TimeGridView } from "./TimeGridView";
import type { CreatedRange } from "./useRangeCreate";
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
  | { state: "error"; error: unknown }
  | { state: "ready"; calendars: CalendarInfo[]; events: CalendarEvent[] };

const tab =
  "h-9 rounded-lg px-3.5 text-sm font-medium text-muted-foreground outline-0 transition-colors duration-(--dur-fast) hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-xs max-md:h-11 max-md:min-w-0 max-md:px-1";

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
  newEventApi,
}: {
  initialDay?: string;
  foundEvent?: string;
  /** Test seam: the clients used to create an event from a dropped mail. */
  mailApis?: MailEventApis;
  /** Test seam: the client that saves a moved or resized event. */
  appointmentsApi?: Pick<AppointmentsApi, "update">;
  /** Test seam: the client the new event form saves with. */
  newEventApi?: AppointmentsApi;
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
  const [attempt, setAttempt] = useState(0);
  const [creating, setCreating] = useState(false);
  const [openOcc, setOpenOcc] = useState<Occurrence | null>(null);
  const eventActions = useEventActionsApi();
  const { undoableDelete, isHidden } = useUndoableDelete();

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
      .catch((error: unknown) => live && setLoaded({ state: "error", error }));
    return () => {
      live = false;
    };
  }, [api, attempt]);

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
      .catch((error: unknown) => live && setLoaded({ state: "error", error }));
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
        new Map([
          ["personal", translate("crm.calendar.calendar_names.personal")],
          ["work", translate("crm.calendar.calendar_names.work")],
        ]),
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

  // The same rules and the same save for a drag in the grids and in the month.
  const canMove = (occ: Occurrence) =>
    isMovable(eventsById.get(occ.eventId), occ, email, zone);
  const moveOccurrence = (
    occ: Occurrence,
    next: { startMs: number; endMs: number },
  ) => {
    const event = eventsById.get(occ.eventId);
    if (event) void moveEvent(occ, event, next);
  };

  // A range dragged over the empty week grid opens the form on that range.
  const [newRange, setNewRange] = useState<DefaultRange | null>(null);
  const createInRange = (range: CreatedRange) => {
    setNewRange({
      start: isoOf(toInstant(range.day, range.startMin, zone)),
      end: isoOf(toInstant(range.day, range.endMin, zone)),
      timeZone: zone,
    });
    setCreating(true);
  };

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
  const moveMonth = (direction: -1 | 1) =>
    setAnchor(shift("month", anchor, direction));
  const toggleCalendar = (calendarId: string) =>
    setHidden((current) => {
      const next = new Set(current);
      if (next.has(calendarId)) next.delete(calendarId);
      else next.add(calendarId);
      return next;
    });
  // Starts everything again: the accounts, then the events.
  const retry = () => {
    setLoaded({ state: "loading" });
    setAttempt((n) => n + 1);
    setVersion((v) => v + 1);
  };
  // The counter in the header leads to the panel (below the grid on a phone).
  const showInvitations = () =>
    document
      .getElementById("calendar-invitations")
      ?.scrollIntoView({ block: "start" });
  const openDay = (day: string) => {
    setAnchor(day);
    setView("day");
  };
  if (accounts?.length === 0) {
    return (
      <div
        role="status"
        className="rounded-2xl border border-border/60 bg-card shadow-xs"
      >
        <EmptyState
          icon={CalendarDays}
          title={translate("crm.calendar.no_account")}
        />
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-start gap-x-4 gap-y-4">
      <h1 className="sr-only">{translate("crm.calendar.title")}</h1>
      <aside
        aria-label={translate("crm.calendar.sidebar")}
        className="flex flex-[0_0_17rem] flex-col gap-4 rounded-2xl border border-border/60 bg-card shadow-xs p-4 max-md:order-2 max-md:flex-[1_1_100%] max-md:px-2"
      >
        <MiniMonth
          anchor={anchor}
          today={today}
          locale={locale}
          onPick={setAnchor}
          onMove={moveMonth}
        />
        {ready ? (
          <CalendarPills
            calendars={ready.calendars}
            names={names}
            tones={tones}
            hidden={hidden}
            onToggle={toggleCalendar}
          />
        ) : loaded.state === "loading" ? (
          <div aria-hidden="true" className="flex flex-wrap gap-2">
            <Skeleton className="h-8 w-24 rounded-full max-md:h-11" />
            <Skeleton className="h-8 w-20 rounded-full max-md:h-11" />
          </div>
        ) : null}
        <PendingInvitations
          invitations={invitations}
          locale={locale}
          zone={zone}
          onAnswer={answer}
          onOpen={openInvitation}
        />
        {accounts && accounts.length > 1 ? (
          <SideSelect
            native
            label={translate("crm.calendar.account")}
            value={accountId ?? ""}
            items={accounts.map((account) => ({
              value: account.accountId,
              label: account.email,
            }))}
            onChange={setChosenAccount}
          />
        ) : null}
        <SideSelect
          label={translate("crm.calendar.time_zone")}
          value={zone}
          items={zoneChoices(zone, locale)}
          onChange={setZone}
        />
        <p className="border-t border-border/60 pt-4 text-xs text-muted-foreground">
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
        className="flex min-w-0 flex-[1_1_32rem] flex-col gap-4 rounded-2xl border border-border/60 bg-card shadow-xs p-4 max-md:px-0 max-md:py-3"
      >
        <div className="max-md:px-3 grid grid-cols-[minmax(0,1fr)_auto_2.75rem] items-center gap-x-3 gap-y-2 [grid-template-areas:'title_nav_nav'_'tabs_tabs_add'] md:flex md:flex-wrap md:gap-x-2">
          <h2
            aria-live="polite"
            className="text-lg leading-tight font-semibold [grid-area:title] first-letter:uppercase md:order-2 md:ml-2 md:text-[26px] md:tracking-tight"
          >
            {title}
          </h2>
          <div className="flex items-center gap-1 justify-self-end [grid-area:nav] md:order-1 md:gap-2">
            {invitations.length > 0 ? (
              <span className="relative mr-2 inline-flex">
                <IconAction
                  action="invitations"
                  label={translate("crm.calendar.invitations_count", {
                    smart_count: invitations.length,
                  })}
                  onClick={showInvitations}
                />
                <Badge
                  aria-hidden="true"
                  className="pointer-events-none absolute -top-1 -right-1 h-5 min-w-5 px-1 tabular-nums"
                >
                  {invitations.length}
                </Badge>
              </span>
            ) : null}
            <IconAction
              action="previousPeriod"
              label={translate("crm.calendar.previous")}
              onClick={() => move(-1)}
            />
            <IconAction
              action="today"
              variant="outline"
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
            className="grid min-w-0 grid-cols-[repeat(4,minmax(0,1fr))] gap-0.5 rounded-xl bg-muted p-1 [grid-area:tabs] md:order-3 md:ml-auto md:flex"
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
            onClick={() => {
              setNewRange(null);
              setCreating(true);
            }}
            className="[grid-area:add] md:order-4 md:ml-3"
          />
        </div>
        {loaded.state === "error" ? (
          <ErrorState error={loaded.error} onRetry={retry} />
        ) : !ready ? (
          <div
            role="status"
            aria-busy="true"
            data-slot="agenda-skeleton"
            className="flex flex-col gap-2"
          >
            <span className="sr-only">{translate("crm.calendar.loading")}</span>
            {[0, 1, 2, 3, 4, 5].map((row) => (
              <Skeleton
                key={row}
                data-row
                className="h-16 w-full rounded-xl max-md:h-14"
              />
            ))}
          </div>
        ) : view === "month" ? (
          <MonthView
            anchor={anchor}
            today={today}
            byDay={byDay}
            ctx={ctx}
            onOpenDay={openDay}
            onOpenEvent={setOpenOcc}
            onDropMail={dropMail}
            movable={canMove}
            onMoveEvent={moveOccurrence}
          />
        ) : view === "list" ? (
          <ListView
            anchor={anchor}
            byDay={byDay}
            ctx={ctx}
            today={today}
            onOpenEvent={setOpenOcc}
            onCreate={() => {
              setNewRange(null);
              setCreating(true);
            }}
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
            movable={canMove}
            onMoveEvent={moveOccurrence}
            onCreateRange={createInRange}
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
          key={newRange?.start ?? "blank"}
          accountId={accountId}
          api={newEventApi}
          defaultRange={newRange ?? undefined}
          open={creating}
          onOpenChange={setCreating}
          onSaved={() => setVersion((v) => v + 1)}
        />
      ) : null}
    </div>
  );
};
