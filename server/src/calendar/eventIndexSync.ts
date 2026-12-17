import { isCalendarIndexerActor } from "../auth/guard.ts";
import type { Db } from "../db/open.ts";
import { normalizeAddress } from "../contacts/addresses.ts";
import { JmapMethodError } from "../stalwart/errors.ts";
import type { StalwartAdminClient } from "../stalwart/admin/index.ts";
import type { calendarIndexerActor } from "./eventIndexActor.ts";
import { eventScope, MAX_TITLE, type EventRow } from "./eventIndex.ts";
import { localToUtcMs, resolveZone } from "./icsZones.ts";
import { listEvents, type CalendarEvent } from "./jmap.ts";

export const POLL_INTERVAL_MS = 20_000;
/** Reconcile window and period (D-H8: the poll plus a 30-day reconcile). */
export const RECONCILE_WINDOW_MS = 30 * 24 * 3600_000;
export const RECONCILE_EVERY_MS = 15 * 60_000;
const CONCURRENCY = 4;
const CHANGES_PAGE = 500;
const GET_BATCH = 50;
const LIST_PAGE = 200;

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const DURATION =
  /^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/;
function durationMs(text: unknown): number {
  const m = typeof text === "string" ? DURATION.exec(text) : null;
  if (!m) return 0;
  const [, w, d, h, min, s] = m.map((x) => Number(x ?? 0));
  return (((w! * 7 + d!) * 24 + h!) * 60 + min!) * 60_000 + s! * 1000;
}

const addressOf = (p: Json): string => {
  if (typeof p.email === "string") return normalizeAddress(p.email);
  const imip = isObject(p.sendTo) ? p.sendTo.imip : undefined;
  return typeof imip === "string"
    ? normalizeAddress(imip.replace(/^mailto:/i, ""))
    : "";
};

/**
 * The index row of a JSCalendar event, or "cancelled" for a cancelled one, or
 * null when it has no usable uid or start. A recurring event is indexed by its
 * first occurrence. Description, location and links are never read.
 */
export function parseEvent(e: CalendarEvent): EventRow | "cancelled" | null {
  if (e.status === "cancelled") return "cancelled";
  if (typeof e.uid !== "string" || e.uid === "" || typeof e.start !== "string")
    return null;
  let start = Date.parse(`${e.start}Z`);
  if (Number.isNaN(start)) return null;
  if (typeof e.timeZone === "string" && e.timeZone !== "") {
    const zone = resolveZone(e.timeZone, () => null);
    const utc = zone ? localToUtcMs(start, zone.offset) : null;
    if (utc !== null) start = utc;
  }
  const end = start + durationMs(e.duration);
  let organizer = "";
  const attendees: string[] = [];
  if (isObject(e.participants)) {
    for (const p of Object.values(e.participants)) {
      if (!isObject(p)) continue;
      const address = addressOf(p);
      if (address === "") continue;
      attendees.push(address);
      if (isObject(p.roles) && p.roles.owner === true) organizer = address;
    }
  }
  return {
    uid: e.uid,
    jmapId: e.id,
    start,
    end,
    title: (typeof e.title === "string" ? e.title : "").slice(0, MAX_TITLE),
    organizer,
    status: e.status === "tentative" ? "tentative" : "confirmed",
    attendees,
  };
}

/**
 * The writer of the index. It needs the Actor of the calendar indexer, and
 * writes only for the user it is given. Re-writing an event replaces it.
 */
export function createEventIndexWriter(
  db: Db,
  actor: ReturnType<typeof calendarIndexerActor>,
) {
  if (!isCalendarIndexerActor(actor)) {
    throw new TypeError(
      "The event index writer needs the calendar indexer Actor",
    );
  }
  const scope = eventScope(db);
  return {
    /** Apply fetched events: cancelled ones are removed, the others upserted. */
    apply(userId: number, events: CalendarEvent[]): void {
      const keep: EventRow[] = [];
      const drop: string[] = [];
      for (const e of events) {
        const row = parseEvent(e);
        if (row === "cancelled") {
          if (typeof e.uid === "string") drop.push(e.uid);
        } else if (row) keep.push(row);
      }
      scope.deleteByUid(userId, drop);
      scope.upsertEvents(userId, keep);
    },
    upsertRows: scope.upsertEvents,
    removeUids: scope.deleteByUid,
    removeJmapIds: scope.deleteByJmapId,
    rebuild(
      userId: number,
      events: CalendarEvent[],
      cursor: string | null,
      now: number,
    ): void {
      const rows = events
        .map(parseEvent)
        .filter((r): r is EventRow => r !== null && r !== "cancelled");
      scope.replaceAll(userId, rows, cursor, now);
    },
    uidsEndingAfter: scope.uidsEndingAfter,
    getState: scope.getState,
    setState: scope.setState,
  };
}

export type EventIndexWriter = ReturnType<typeof createEventIndexWriter>;

/** What an appointment write hands over: the event the CRM just saved. */
export type AppointmentEvent = {
  uid: string;
  title: string;
  start: string;
  end: string;
  status: string;
  organizer: string;
  participants: { email: string }[];
};

/** Feed from appointments (HUB-5): the organizer's index follows at once, before the next poll. */
export function createAppointmentSink(
  db: Db,
  writer: EventIndexWriter,
  log?: SyncLog,
) {
  function write(accountId: string, event: AppointmentEvent): void {
    const user = db
      .prepare("select id from users where stalwart_account_id = ?")
      .get(accountId) as { id: number } | undefined;
    if (!user) return;
    if (event.status === "cancelled") {
      writer.removeUids(user.id, [event.uid]);
      return;
    }
    const start = Date.parse(event.start);
    const end = Date.parse(event.end);
    if (Number.isNaN(start) || Number.isNaN(end)) return;
    const organizer = normalizeAddress(event.organizer);
    writer.upsertRows(user.id, [
      {
        uid: event.uid,
        // The poll fills the JMAP id when it sees the event.
        jmapId: null,
        start,
        end,
        title: event.title.slice(0, MAX_TITLE),
        organizer,
        status: event.status === "tentative" ? "tentative" : "confirmed",
        attendees: [
          organizer,
          ...event.participants.map((p) => normalizeAddress(p.email)),
        ],
      },
    ]);
  }
  return {
    record(accountId: string, event: AppointmentEvent): void {
      try {
        write(accountId, event);
      } catch (err) {
        // The index is a cache the poll repairs: a failed write never fails the appointment.
        log?.warn(
          `event-index: appointment write failed: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    },
  };
}

export type SyncLog = { warn: (msg: string) => void };

export type EventIndexSyncDeps = {
  db: Db;
  admin: () => StalwartAdminClient;
  actor: ReturnType<typeof calendarIndexerActor>;
  now?: () => number;
  log?: SyncLog;
  reconcileEveryMs?: number;
};

const isStateLost = (error: unknown): boolean =>
  error instanceof JmapMethodError &&
  (error.type === "invalidArguments" ||
    error.type === "cannotCalculateChanges");

const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];

/**
 * The calendar feed worker: per user, `CalendarEvent/changes` from a stored
 * state; on `invalidArguments` or `cannotCalculateChanges` (Stalwart 1.2.1
 * answers the former for an old state, spike HUB-0) the state is dropped and
 * the index is rebuilt from scratch. A reconcile over the last 30 days runs
 * every few minutes. Nothing here leaves the Stalwart client: no outbound call.
 */
export function createEventIndexSync(deps: EventIndexSyncDeps) {
  const { db, log } = deps;
  const now = deps.now ?? Date.now;
  const reconcileEvery = deps.reconcileEveryMs ?? RECONCILE_EVERY_MS;
  const writer = createEventIndexWriter(db, deps.actor);

  async function fetchAll(accountId: string, after?: string) {
    const out: CalendarEvent[] = [];
    for (let position = 0; ; position += LIST_PAGE) {
      const page = await listEvents(deps.admin(), accountId, {
        ...(after ? { after } : {}),
        position,
        limit: LIST_PAGE,
      });
      out.push(...page.events);
      if (page.events.length === 0 || position + LIST_PAGE >= page.total) break;
    }
    return out;
  }

  /** The state of the calendar now, read before a full listing so nothing slips between them. */
  async function currentState(accountId: string): Promise<string | null> {
    const answer = await deps
      .admin()
      .calendars("CalendarEvent/get", { accountId, ids: [] });
    return typeof answer.state === "string" ? answer.state : null;
  }

  async function rebuild(userId: number, accountId: string) {
    const state = await currentState(accountId);
    const events = await fetchAll(accountId);
    writer.rebuild(userId, events, state, now());
  }

  async function fetchByIds(accountId: string, ids: string[]) {
    const out: CalendarEvent[] = [];
    for (let i = 0; i < ids.length; i += GET_BATCH) {
      const answer = await deps.admin().calendars("CalendarEvent/get", {
        accountId,
        ids: ids.slice(i, i + GET_BATCH),
      });
      if (Array.isArray(answer.list)) {
        out.push(...(answer.list as CalendarEvent[]));
      }
    }
    return out;
  }

  async function followChanges(
    userId: number,
    accountId: string,
    since: string,
  ) {
    let state = since;
    for (;;) {
      const answer = await deps.admin().calendars("CalendarEvent/changes", {
        accountId,
        sinceState: state,
        maxChanges: CHANGES_PAGE,
      });
      const next = answer.newState;
      if (typeof next !== "string") {
        throw new TypeError("CalendarEvent/changes without newState");
      }
      const changed = [...strings(answer.created), ...strings(answer.updated)];
      const events = await fetchByIds(accountId, changed);
      writer.removeJmapIds(userId, strings(answer.destroyed));
      writer.apply(userId, events);
      state = next;
      writer.setState(
        userId,
        { cursor: state, reconciledAt: writer.getState(userId).reconciledAt },
        now(),
      );
      if (answer.hasMoreChanges !== true) return;
    }
  }

  async function reconcile(userId: number, accountId: string) {
    const since = now() - RECONCILE_WINDOW_MS;
    const events = await fetchAll(accountId, new Date(since).toISOString());
    const seen = new Set(
      events.flatMap((e) => (typeof e.uid === "string" ? [e.uid] : [])),
    );
    writer.removeUids(
      userId,
      writer.uidsEndingAfter(userId, since).filter((uid) => !seen.has(uid)),
    );
    writer.apply(userId, events);
    writer.setState(
      userId,
      { cursor: writer.getState(userId).cursor, reconciledAt: now() },
      now(),
    );
  }

  async function syncUser(userId: number, accountId: string): Promise<void> {
    const state = writer.getState(userId);
    if (state.cursor === null) return rebuild(userId, accountId);
    try {
      await followChanges(userId, accountId, state.cursor);
    } catch (error) {
      if (!isStateLost(error)) throw error;
      return rebuild(userId, accountId);
    }
    if (
      state.reconciledAt === null ||
      now() - state.reconciledAt >= reconcileEvery
    ) {
      await reconcile(userId, accountId);
    }
  }

  return {
    syncUser,
    /** One pass over every enabled user, a few at a time; one user's failure never stops the others. */
    async run(): Promise<void> {
      const users = db
        .prepare(
          "select id, stalwart_account_id as accountId from users where disabled_at is null",
        )
        .all() as { id: number; accountId: string }[];
      let next = 0;
      const worker = async () => {
        while (next < users.length) {
          const user = users[next++]!;
          try {
            await syncUser(user.id, user.accountId);
          } catch (error) {
            // Names the error class only: never a title, address or message.
            log?.warn(
              `event-index: sync failed (${error instanceof Error ? error.name : "Error"})`,
            );
          }
        }
      };
      await Promise.all(
        Array.from({ length: Math.min(CONCURRENCY, users.length) }, worker),
      );
    },
  };
}

export type EventIndexSync = ReturnType<typeof createEventIndexSync>;
