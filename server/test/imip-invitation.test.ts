import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { SESSION_COOKIE } from "../src/auth/session.ts";
import type { Db } from "../src/db/open.ts";
import type { FastifyInstance } from "fastify";
import {
  compareLocalCopy,
  MAX_ICS_BYTES,
  parseInvitation,
  type Invitation,
} from "../src/calendar/icsInbound.ts";
import { verifyInvitation } from "../src/mail/render/invitationVerify.ts";
import { makeBareApp } from "./helpers.ts";
import {
  defaultMailAccounts,
  startFakeMailServer,
  type FakeMailServer,
} from "./fixtures/jmap-mail-server.ts";

const fixture = (name: string) =>
  readFileSync(new URL(`./fixtures/imip/${name}.ics`, import.meta.url), "utf8");

type Expected = Partial<{
  method: string;
  uid: string;
  sequence: number;
  status: string | null;
  allDay: boolean;
  start: string;
  startZone: string | null;
  startLocal: string;
  end: string;
  endLocal: string;
  summary: string;
  location: string | null;
  organizer: string;
  organizerName: string | null;
  attendees: [string, string][];
  recurrence: Invitation["recurrence"];
}>;

const CASES: Record<string, Expected> = {
  "gmail-request": {
    method: "REQUEST",
    uid: "gmail-1111@google.com",
    sequence: 0,
    status: "confirmed",
    start: "2026-12-10T14:00:00Z",
    startZone: "UTC",
    end: "2026-12-10T15:00:00Z",
    summary: "Quarterly review",
    location: "Salle Pasteur, 2e etage",
    organizer: "alice@example.com",
    organizerName: "Alice Martin",
    attendees: [
      ["bob@example.test", "needs-action"],
      ["alice@example.com", "accepted"],
      ["carl@example.org", "tentative"],
    ],
  },
  "gmail-cancel": {
    method: "CANCEL",
    sequence: 1,
    status: "cancelled",
    start: "2026-12-10T14:00:00Z",
  },
  "outlook-windows-tz": {
    method: "REQUEST",
    sequence: 2,
    start: "2026-12-10T09:00:00Z",
    startZone: "Europe/Paris",
    startLocal: "2026-12-10T10:00:00",
    end: "2026-12-10T10:30:00Z",
    summary: "Point budget",
    organizer: "marie.dupont@contoso.example",
    organizerName: "Dupont, Marie",
  },
  "outlook-custom-vtimezone-summer": {
    start: "2026-07-02T12:00:00Z",
    startZone: "Customized Time Zone",
    end: "2026-07-02T13:00:00Z",
  },
  "apple-paris": {
    uid: "APPLE-AAAA-BBBB",
    start: "2026-12-11T14:30:00Z",
    startZone: "Europe/Paris",
    end: "2026-12-11T15:30:00Z",
    summary: "Cafe",
    organizer: "chloe@icloud.example",
  },
  "apple-allday": {
    allDay: true,
    startLocal: "2026-12-24",
    endLocal: "2026-12-26",
    start: "2026-12-24T00:00:00Z",
    startZone: null,
  },
  zoom: {
    start: "2026-12-15T08:00:00Z",
    location: "https://zoom.us/j/85012345678?pwd=abcdef",
    organizer: "host@zoom.example",
  },
  "teams-windows-tz-long-attendee": {
    start: "2026-12-08T08:00:00Z",
    startZone: "Europe/Berlin",
    end: "2026-12-08T08:30:00Z",
    location: "Microsoft Teams Meeting",
    attendees: [["bob@example.test", "needs-action"]],
  },
  calendly: {
    start: "2026-12-09T13:00:00Z",
    end: "2026-12-09T13:30:00Z",
    status: "confirmed",
    summary: "Appel decouverte avec Julie",
  },
  "ovh-lf-tzparis": {
    start: "2026-12-12T08:30:00Z",
    end: "2026-12-12T09:30:00Z",
    location: "12 rue de la Paix, Paris",
  },
  "recurring-weekly": {
    summary: "Stand-up",
    start: "2026-12-08T09:00:00Z",
    recurrence: {
      freq: "WEEKLY",
      interval: 2,
      count: 10,
      until: null,
      byDay: ["TU", "TH"],
    },
  },
  "recurring-monthly-until": {
    recurrence: {
      freq: "MONTHLY",
      interval: 1,
      count: null,
      until: "2027-12-31T00:00:00Z",
      byDay: [],
    },
  },
  "reply-accepted": {
    method: "REPLY",
    attendees: [["bob@example.test", "accepted"]],
  },
  "counter-proposal": {
    method: "COUNTER",
    start: "2026-12-11T15:00:00Z",
    attendees: [["bob@example.test", "tentative"]],
  },
  "folded-lines": {
    summary:
      "Reunion de lancement du projet avec toute l'equipe commerciale et technique, ordre du jour: budget, planning, risques, responsabilites et prochaines etapes",
    organizerName:
      "Organisateur avec un nom vraiment tres tres long pour forcer le pliage",
  },
  utf8: {
    summary: "Réunion équipe — café ☕ 日本語",
    location: "Café de l'Été, Zürich",
    organizerName: "Zoë Müller",
    attendees: [["lukasz@example.test", "needs-action"]],
  },
  duration: { start: "2026-12-17T09:00:00Z", end: "2026-12-17T10:30:00Z" },
  "gmail-update-escapes": {
    sequence: 3,
    summary: "Quarterly review, moved; room 4",
    start: "2026-12-10T15:30:00Z",
  },
  "new-york-iana": {
    start: "2026-12-10T14:00:00Z",
    startZone: "America/New_York",
  },
  "floating-time": {
    method: "PUBLISH",
    start: "2026-12-18T09:00:00Z",
    startZone: null,
  },
};

describe("inbound iMIP fixtures", () => {
  it("has twenty fixtures", () => {
    expect(Object.keys(CASES)).toHaveLength(20);
  });

  it("reads all fixtures with the expected fields within one second", () => {
    const started = performance.now();
    const results = Object.keys(CASES).map((name) => ({
      name,
      parsed: parseInvitation(fixture(name)),
    }));
    expect(performance.now() - started).toBeLessThan(1000);
    for (const { name, parsed } of results) {
      const want = CASES[name]!;
      expect(parsed.ok, name).toBe(true);
      if (!parsed.ok) continue;
      const i = parsed.invitation;
      if (want.method) expect(i.method, name).toBe(want.method);
      if (want.uid) expect(i.uid, name).toBe(want.uid);
      if (want.sequence !== undefined)
        expect(i.sequence, name).toBe(want.sequence);
      if (want.status !== undefined) expect(i.status, name).toBe(want.status);
      if (want.allDay !== undefined) expect(i.allDay, name).toBe(want.allDay);
      if (want.start) expect(i.start.utc, name).toBe(want.start);
      if (want.startZone !== undefined)
        expect(i.start.zone, name).toBe(want.startZone);
      if (want.startLocal) expect(i.start.local, name).toBe(want.startLocal);
      if (want.end) expect(i.end.utc, name).toBe(want.end);
      if (want.endLocal) expect(i.end.local, name).toBe(want.endLocal);
      if (want.summary !== undefined)
        expect(i.summary, name).toBe(want.summary);
      if (want.location !== undefined)
        expect(i.location, name).toBe(want.location);
      if (want.organizer) expect(i.organizer?.email, name).toBe(want.organizer);
      if (want.organizerName !== undefined) {
        expect(i.organizer?.name, name).toBe(want.organizerName);
      }
      if (want.attendees) {
        expect(
          i.attendees.map((a) => [a.email, a.partstat]),
          name,
        ).toEqual(want.attendees);
      }
      if (want.recurrence) expect(i.recurrence, name).toEqual(want.recurrence);
    }
  });

  it("reads a master event rather than an override of a recurring series", () => {
    const parsed = parseInvitation(fixture("recurring-weekly"));
    expect(parsed.ok && parsed.invitation.start.local).toBe(
      "2026-12-08T10:00:00",
    );
  });
});

describe("inbound iMIP: hostile input", () => {
  const wrap = (events: string) =>
    `BEGIN:VCALENDAR\r\nMETHOD:REQUEST\r\nVERSION:2.0\r\n${events}END:VCALENDAR\r\n`;
  const event = (extra: string) =>
    `BEGIN:VEVENT\r\nUID:x\r\nDTSTART:20261210T100000Z\r\nDTEND:20261210T110000Z\r\n${extra}END:VEVENT\r\n`;

  it("rejects a calendar over 256 KB", () => {
    const big = event(`DESCRIPTION:${"a".repeat(300 * 1024)}\r\n`);
    expect(parseInvitation(wrap(big))).toEqual({
      ok: false,
      error: "too_large",
    });
    expect(MAX_ICS_BYTES).toBe(256 * 1024);
  });

  it("rejects 200 attendees", () => {
    const lines = Array.from(
      { length: 200 },
      (_, n) => `ATTENDEE:mailto:p${n}@example.test\r\n`,
    ).join("");
    expect(parseInvitation(wrap(event(lines)))).toEqual({
      ok: false,
      error: "too_many_attendees",
    });
  });

  it("rejects an input with too many lines", () => {
    const lines = Array.from({ length: 6000 }, (_, n) => `X-N${n}:v\r\n`).join(
      "",
    );
    expect(parseInvitation(wrap(event(lines)))).toEqual({
      ok: false,
      error: "too_many_lines",
    });
  });

  it.each([
    ["empty", ""],
    ["plain text", "hello there"],
    ["binary", "\u0000\u0001\u0002￿"],
    ["no calendar", "BEGIN:VEVENT\r\nUID:x\r\nEND:VEVENT\r\n"],
    [
      "no uid",
      wrap("BEGIN:VEVENT\r\nDTSTART:20261210T100000Z\r\nEND:VEVENT\r\n"),
    ],
    ["no start", wrap("BEGIN:VEVENT\r\nUID:x\r\nEND:VEVENT\r\n")],
    [
      "bad date",
      wrap(event("").replace("20261210T100000Z", "20261340T100000Z")),
    ],
    [
      "end before start",
      wrap(event("").replace("20261210T110000Z", "20261209T110000Z")),
    ],
    ["unterminated", "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:x\r\n"],
  ])("returns a typed error, not an exception, for %s", (_name, text) => {
    const parsed = parseInvitation(text);
    expect(parsed.ok).toBe(false);
  });

  it("reports a calendar without event and an unknown zone as such", () => {
    expect(
      parseInvitation(wrap("BEGIN:VTODO\r\nUID:t\r\nEND:VTODO\r\n")),
    ).toEqual({
      ok: false,
      error: "no_event",
    });
    expect(
      parseInvitation(
        wrap(
          event("").replace(
            "DTSTART:20261210T100000Z",
            "DTSTART;TZID=Nowhere/Land:20261210T100000",
          ),
        ),
      ),
    ).toEqual({ ok: false, error: "unsupported_timezone" });
  });

  it("keeps markup as plain text and caps text values", () => {
    const parsed = parseInvitation(
      wrap(
        event(
          `SUMMARY:<img src=x onerror=alert(1)>${"z".repeat(5000)}\r\nLOCATION:${"l".repeat(5000)}\r\n`,
        ),
      ),
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.invitation.summary.startsWith("<img src=x")).toBe(true);
    expect(parsed.invitation.summary.length).toBeLessThanOrEqual(500);
    expect(parsed.invitation.location!.length).toBeLessThanOrEqual(500);
  });

  it.each(PROTO_TZIDS)(
    "never resolves the TZID %s to an inherited property",
    (tzid) => {
      const tz = `BEGIN:VTIMEZONE\r\nTZID:${tzid}\r\nX-LIC-LOCATION:Europe/Paris\r\nEND:VTIMEZONE\r\n`;
      const bare = event("").replace(
        "DTSTART:20261210T100000Z",
        `DTSTART;TZID=${tzid}:20261210T100000`,
      );
      for (const text of [wrap(tz + bare), wrap(bare)]) {
        const parsed = parseInvitation(text);
        if (parsed.ok) {
          const zone = parsed.invitation.start.zone;
          expect(zone === null || typeof zone === "string").toBe(true);
          expect(zone).not.toBe("function");
        } else {
          expect(parsed.error).toBe("unsupported_timezone");
        }
      }
    },
  );

  it("rejects an end beyond year 9999", () => {
    const far = event("").replace(
      "DTSTART:20261210T100000Z\r\nDTEND:20261210T110000Z",
      "DTSTART:99991231T235959Z\r\nDURATION:P9999W",
    );
    expect(parseInvitation(wrap(far))).toEqual({
      ok: false,
      error: "malformed",
    });
  });

  it("strips bidi and zero-width characters from text and names", () => {
    const parsed = parseInvitation(
      wrap(
        event(
          "SUMMARY:pay\u202Egnp.exe\u200B\uFEFF\u2066x\r\nLOCATION:Ro\u200Fom\r\nORGANIZER;CN=Al\u202Eice:mailto:a@example.test\r\n",
        ),
      ),
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.invitation.summary).toBe("paygnp.exex");
    expect(parsed.invitation.location).toBe("Room");
    expect(parsed.invitation.organizer?.name).toBe("Alice");
  });

  it("keeps zone names short and survives many distinct invalid zones", () => {
    const long = "A".repeat(300);
    const text = wrap(
      `BEGIN:VTIMEZONE\r\nTZID:${long}\r\nBEGIN:STANDARD\r\nDTSTART:19700101T000000\r\nTZOFFSETFROM:+0100\r\nTZOFFSETTO:+0100\r\nEND:STANDARD\r\nEND:VTIMEZONE\r\n` +
        event("").replace(
          "DTSTART:20261210T100000Z",
          `DTSTART;TZID=${long}:20261210T100000`,
        ),
    );
    const parsed = parseInvitation(text);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.invitation.start.zone!.length).toBeLessThanOrEqual(64);
    for (let n = 0; n < 600; n++) {
      parseInvitation(
        wrap(
          event("").replace(
            "DTSTART:20261210T100000Z",
            `DTSTART;TZID=Bad/Zone${n}:20261210T100000`,
          ),
        ),
      );
    }
  });

  it("survives pathological quoting and nesting quickly", () => {
    const started = performance.now();
    const quotes = `ATTENDEE;CN=${'"a;'.repeat(1300)}:mailto:a@example.test\r\n`;
    const nest = "BEGIN:X\r\n".repeat(500);
    for (const text of [
      wrap(event(quotes)),
      wrap(event(nest)),
      `${";".repeat(200_000)}:\r\n`,
    ]) {
      parseInvitation(text);
    }
    expect(performance.now() - started).toBeLessThan(500);
  });
});

describe("verification", () => {
  const request = {
    method: "REQUEST" as const,
    organizer: { email: "alice@example.com", name: null },
    attendees: [],
  };
  const ours = "mail.example.test";
  const pass =
    "mail.example.test; dkim=pass header.d=example.com; spf=pass smtp.mailfrom=alice@example.com";

  it("is true when the organizer is the sender and our server passed the message", () => {
    expect(
      verifyInvitation(request, ["alice@example.com"], pass, ours).verified,
    ).toBe(true);
    expect(
      verifyInvitation(
        request,
        ["Alice@Example.com"],
        "mail.example.test; dmarc=pass header.from=example.com",
        ours,
      ).verified,
    ).toBe(true);
  });

  it("is false when the organizer is not the sender", () => {
    const r = verifyInvitation(request, ["mallory@example.com"], pass, ours);
    expect(r).toMatchObject({ verified: false, senderMatches: false });
  });

  it("is false when the result is not exposed", () => {
    expect(
      verifyInvitation(request, ["alice@example.com"], null, ours),
    ).toEqual({
      verified: false,
      senderMatches: true,
      authenticated: null,
    });
  });

  it("is false when the message failed or the pass is from a foreign domain", () => {
    for (const header of [
      "mail.example.test; dkim=fail header.d=example.com; spf=softfail smtp.mailfrom=alice@example.com; dmarc=fail",
      "mail.example.test; dkim=pass header.d=attacker.test",
      "mail.example.test; spf=pass smtp.mailfrom=alice@example.com",
    ]) {
      expect(
        verifyInvitation(request, ["alice@example.com"], header, ours).verified,
        header,
      ).toBe(false);
    }
  });

  it("ignores a result written by someone else than our server", () => {
    for (const header of [
      "evil.example; dmarc=pass header.from=example.com",
      "relay.example; dkim=pass header.d=example.com",
      "mail.example.test.evil.example; dmarc=pass",
    ]) {
      expect(
        verifyInvitation(request, ["alice@example.com"], header, ours).verified,
        header,
      ).toBe(false);
    }
  });

  it("is false when this server has no known hostname", () => {
    expect(
      verifyInvitation(request, ["alice@example.com"], pass, null).verified,
    ).toBe(false);
  });

  it("is false with several different senders", () => {
    expect(
      verifyInvitation(
        request,
        ["alice@example.com", "bob@example.com"],
        pass,
        ours,
      ).verified,
    ).toBe(false);
  });

  it("checks the attendee, not the organizer, for a REPLY", () => {
    const reply = {
      method: "REPLY" as const,
      organizer: { email: "alice@example.com", name: null },
      attendees: [
        { email: "bob@example.test", name: null, partstat: "accepted" },
      ],
    };
    const header = "mail.example.test; dmarc=pass header.from=example.test";
    expect(
      verifyInvitation(reply, ["bob@example.test"], header, ours).verified,
    ).toBe(true);
    expect(
      verifyInvitation(reply, ["alice@example.com"], header, ours).verified,
    ).toBe(false);
  });
});

describe("local copy comparison", () => {
  it("names none, same, older and newer", () => {
    expect(compareLocalCopy(null, 2)).toBe("none");
    expect(compareLocalCopy(2, 2)).toBe("same");
    expect(compareLocalCopy(1, 2)).toBe("older");
    expect(compareLocalCopy(3, 2)).toBe("newer");
  });
});

// ---- route -----------------------------------------------------------------

const AUTH = "header:Authentication-Results:asText:all";
const SERVER_ID = "mail.example.test";

type Current = { app: FastifyInstance; db: Db; server: FakeMailServer };
let current: Current | undefined;

afterEach(async () => {
  await current?.app.close();
  current?.db.close();
  await current?.server.close();
  current = undefined;
});

const PROTO_TZIDS = ["constructor", "toString", "__proto__", "hasOwnProperty"];
const SEQ_STATES = ["none", "same", "older", "newer"];
const customIcs = (uid: string, sequence: number, tzid?: string) => ({
  type: "text/calendar",
  body:
    "BEGIN:VCALENDAR\r\nMETHOD:REQUEST\r\nVERSION:2.0\r\n" +
    (tzid
      ? `BEGIN:VTIMEZONE\r\nTZID:${tzid}\r\nX-LIC-LOCATION:Europe/Paris\r\nEND:VTIMEZONE\r\n`
      : "") +
    `BEGIN:VEVENT\r\nUID:${uid}\r\nSEQUENCE:${sequence}\r\n` +
    (tzid
      ? `DTSTART;TZID=${tzid}:20261210T100000\r\n`
      : "DTSTART:20261210T100000Z\r\n") +
    "DTEND:20261210T110000Z\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n",
});
const ics = (name: string) => ({ type: "text/calendar", body: fixture(name) });

function accounts() {
  const base = defaultMailAccounts();
  const a = base["acc-a"]!;
  const mail = (
    id: string,
    from: string,
    part: Record<string, unknown>,
    results?: string[],
    where: "textBody" | "attachments" = "textBody",
  ) => ({
    id,
    mailboxIds: { "a-inbox": true },
    keywords: {},
    subject: id,
    from: [{ name: null, email: from }],
    [where]: [
      { partId: "1", blobId: `${id}-blob`, name: "invite.ics", ...part },
    ],
    ...(results ? { [AUTH]: results } : {}),
  });
  const good = [`${SERVER_ID}; dkim=pass header.d=example.com`];
  a.emails.push(
    mail(
      "a-inline",
      "alice@example.com",
      { type: "text/calendar", size: 900 },
      good,
    ),
    mail(
      "a-attached",
      "alice@example.com",
      { type: "application/ics" },
      good,
      "attachments",
    ),
    mail("a-spoof", "mallory@example.net", { type: "text/calendar" }, good),
    mail("a-noauth", "alice@example.com", { type: "text/calendar" }),
    mail("a-foreign", "alice@example.com", { type: "text/calendar" }, [
      "evil.example; dmarc=pass header.from=example.com",
    ]),
    // Topmost header is a relay's failure; a forged one below claims our host passed.
    mail("a-forged-lower", "alice@example.com", { type: "text/calendar" }, [
      "relay.example; dmarc=fail header.from=example.com",
      `${SERVER_ID}; dmarc=pass header.from=example.com`,
    ]),
    mail("a-forged-failing", "alice@example.com", { type: "text/calendar" }, [
      `${SERVER_ID}; dkim=fail header.d=example.com; dmarc=fail`,
      `${SERVER_ID}; dmarc=pass header.from=example.com`,
    ]),
    // Nothing of ours on top: a forged entry of our host is the only pass.
    mail("a-forged-only", "alice@example.com", { type: "text/calendar" }, [
      "relay.example; none",
      `${SERVER_ID}; dmarc=pass header.from=example.com`,
    ]),
    mail("a-dmarc", "alice@example.com", { type: "text/calendar" }, [
      `${SERVER_ID}; dmarc=pass header.from=example.com`,
      `${SERVER_ID}; dmarc=fail header.from=example.com`,
    ]),
    mail("a-empty-list", "alice@example.com", { type: "text/calendar" }, []),
    mail(
      "a-big",
      "alice@example.com",
      { type: "text/calendar", size: 300 * 1024 },
      good,
    ),
    mail(
      "a-lying",
      "alice@example.com",
      { type: "text/calendar", size: 10 },
      good,
    ),
    mail("a-bad", "alice@example.com", { type: "text/calendar" }, good),
    mail(
      "a-plain",
      "alice@example.com",
      { type: "text/plain", name: "note.txt" },
      good,
    ),
    mail("a-reply", "bob@example.test", { type: "text/calendar" }, [
      `${SERVER_ID}; dmarc=pass header.from=example.test`,
    ]),
  );
  for (const tzid of PROTO_TZIDS) {
    a.emails.push(
      mail(
        `a-tz-${tzid}`,
        "alice@example.com",
        { type: "text/calendar" },
        good,
      ),
    );
  }
  for (const state of SEQ_STATES) {
    a.emails.push(
      mail(
        `a-seq-${state}`,
        "alice@example.com",
        { type: "text/calendar" },
        good,
      ),
    );
  }
  a.calendarEvents = [
    { id: "ev-same", uid: "seq-same", sequence: 2 },
    { id: "ev-older", uid: "seq-older", sequence: 1 },
    { id: "ev-newer", uid: "seq-newer", sequence: 3 },
  ];
  a.blobs = {
    ...a.blobs,
    ...Object.fromEntries(
      PROTO_TZIDS.map((t) => [`a-tz-${t}-blob`, customIcs("tz-uid", 0, t)]),
    ),
    ...Object.fromEntries(
      SEQ_STATES.map((st) => [`a-seq-${st}-blob`, customIcs(`seq-${st}`, 2)]),
    ),
    "a-inline-blob": ics("gmail-request"),
    "a-attached-blob": ics("outlook-windows-tz"),
    "a-spoof-blob": ics("gmail-request"),
    "a-noauth-blob": ics("gmail-request"),
    "a-foreign-blob": ics("gmail-request"),
    "a-forged-lower-blob": ics("gmail-request"),
    "a-forged-failing-blob": ics("gmail-request"),
    "a-forged-only-blob": ics("gmail-request"),
    "a-dmarc-blob": ics("gmail-request"),
    "a-empty-list-blob": ics("gmail-request"),
    "a-big-blob": { type: "text/calendar", body: "x".repeat(300 * 1024) },
    "a-lying-blob": { type: "text/calendar", body: "x".repeat(300 * 1024) },
    "a-bad-blob": {
      type: "text/calendar",
      body: "BEGIN:VCALENDAR\r\nnot really",
    },
    "a-plain-blob": { type: "text/plain", body: "hello" },
    "a-reply-blob": ics("reply-accepted"),
  };
  return base;
}

async function setup() {
  const server = await startFakeMailServer({ accounts: accounts() });
  const { app, db } = await makeBareApp(
    {
      STALWART_INTERNAL_URL: server.origin,
      STALWART_ADMIN_KEY: server.key,
      STALWART_URL: `https://${SERVER_ID}`,
    },
    { requestsPerMinute: 10_000, authFailuresPerMinute: 10_000 },
  );
  current = { app, db, server };
  const addUser = (n: string) => {
    const email = `${n}@example.test`;
    db.prepare(
      "insert into users (stalwart_account_id, email, role, created_at) values (?, ?, 'user', 0)",
    ).run(`acc-${n}`, email);
    return {
      cookie: `${SESSION_COOKIE}=${app.sessions.create({ subject: `acc-${n}`, email })}`,
      "sec-fetch-site": "same-origin",
    };
  };
  const a = addUser("a");
  const b = addUser("b");
  await app.ready();
  const get = (
    headers: Record<string, string>,
    id: string,
    account = "acc-a",
  ) =>
    app.inject({
      url: `/api/mail/accounts/${account}/messages/${id}/invitation`,
      headers,
    });
  return { a, b, get, server };
}

describe("invitation route", () => {
  it("returns the typed invitation of an inline part, verified, with no local copy", async () => {
    const { a, get } = await setup();
    const res = await get(a, "a-inline");
    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("private, no-store");
    const { invitation, error } = res.json();
    expect(error).toBeNull();
    expect(invitation).toMatchObject({
      method: "REQUEST",
      uid: "gmail-1111@google.com",
      sequence: 0,
      start: { utc: "2026-12-10T14:00:00Z", zone: "UTC" },
      organizer: { email: "alice@example.com" },
      verified: true,
      verification: { senderMatches: true, authenticated: true },
    });
    expect(invitation.attendees).toHaveLength(3);
    expect(invitation.localCopy).toEqual({ state: "none", eventId: null });
  });

  it("reads an .ics attachment with a Windows zone", async () => {
    const { a, get } = await setup();
    const { invitation } = (await get(a, "a-attached")).json();
    expect(invitation.start).toMatchObject({
      utc: "2026-12-10T09:00:00Z",
      zone: "Europe/Paris",
    });
    expect(invitation.verified).toBe(false); // organizer is not the sender
  });

  it("is not verified when the sender is not the organizer", async () => {
    const { a, get } = await setup();
    const { invitation } = (await get(a, "a-spoof")).json();
    expect(invitation.verified).toBe(false);
    expect(invitation.verification.senderMatches).toBe(false);
  });

  it("is not verified, and says so, when the server exposes no result", async () => {
    const { a, get } = await setup();
    const { invitation } = (await get(a, "a-noauth")).json();
    expect(invitation.verified).toBe(false);
    expect(invitation.verification.authenticated).toBeNull();
  });

  it("is not verified when the pass was written by a foreign server", async () => {
    const { a, get } = await setup();
    expect((await get(a, "a-foreign")).json().invitation.verified).toBe(false);
  });

  it("reads only the topmost Authentication-Results: a forged lower one of our host changes nothing", async () => {
    const { a, get } = await setup();
    for (const id of ["a-forged-lower", "a-forged-failing", "a-forged-only"]) {
      const { invitation } = (await get(a, id)).json();
      expect(invitation.verified, id).toBe(false);
      expect(invitation.verification.authenticated, id).toBe(false);
    }
  });

  it("verifies when the topmost header is ours and passes, and not when the list is empty", async () => {
    const { a, get } = await setup();
    expect((await get(a, "a-dmarc")).json().invitation.verified).toBe(true);
    const empty = (await get(a, "a-empty-list")).json().invitation;
    expect(empty.verified).toBe(false);
    expect(empty.verification.authenticated).toBeNull();
  });

  it("verifies a REPLY by its attendee", async () => {
    const { a, get } = await setup();
    const { invitation } = (await get(a, "a-reply")).json();
    expect(invitation).toMatchObject({ method: "REPLY", verified: true });
  });

  it("answers a typed error for a calendar over 256 KB, declared or not", async () => {
    const { a, get } = await setup();
    for (const id of ["a-big", "a-lying"]) {
      const res = await get(a, id);
      expect(res.statusCode, id).toBe(200);
      expect(res.json(), id).toEqual({ invitation: null, error: "too_large" });
    }
  });

  it("answers a typed error, never a 500, for a malformed calendar", async () => {
    const { a, get } = await setup();
    const res = await get(a, "a-bad");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ invitation: null, error: "no_event" });
  });

  it("answers no_invitation for a message without calendar part", async () => {
    const { a, get } = await setup();
    expect((await get(a, "a-m1")).json()).toEqual({
      invitation: null,
      error: "no_invitation",
    });
    expect((await get(a, "a-plain")).json().error).toBe("no_invitation");
  });

  it("answers 404 for an unknown message and for a message of another account", async () => {
    const { a, get } = await setup();
    expect((await get(a, "nope")).statusCode).toBe(404);
    expect((await get(a, "b-m1")).statusCode).toBe(404);
  });

  it("never lets user B read user A's message", async () => {
    const { b, get, server } = await setup();
    const before = server.requests.length;
    const res = await get(b, "a-inline", "acc-a");
    expect(res.statusCode).toBe(403);
    expect(res.body).not.toContain("gmail-1111");
    expect(server.requests.length).toBe(before);
  });

  it.each(PROTO_TZIDS)(
    "answers 200, never a 500, for the TZID %s",
    async (tzid) => {
      const { a, get } = await setup();
      const res = await get(a, `a-tz-${tzid}`);
      expect(res.statusCode).toBe(200);
      const { invitation, error } = res.json();
      if (invitation) expect(typeof invitation.start.zone).toBe("string");
      else expect(error).toBe("unsupported_timezone");
    },
  );

  it.each([
    ["none", null],
    ["same", "ev-same"],
    ["older", "ev-older"],
    ["newer", "ev-newer"],
  ])(
    "reports the local copy as %s by comparing sequences of the event found by uid",
    async (state, eventId) => {
      const { a, get, server } = await setup();
      const res = await get(a, `a-seq-${state}`);
      expect(res.statusCode).toBe(200);
      expect(res.json().invitation.localCopy).toEqual({ state, eventId });
      const queries = server.requests
        .map(
          (r) =>
            (r.body as { methodCalls?: unknown[][] } | null)?.methodCalls?.[0],
        )
        .filter((c) => c?.[0] === "CalendarEvent/query");
      expect(queries).toHaveLength(1);
      expect((queries[0]![1] as { filter: { uid: string } }).filter.uid).toBe(
        `seq-${state}`,
      );
    },
  );

  it("is listed in the OpenAPI document", async () => {
    const { a } = await setup();
    const doc = (
      await current!.app.inject({ url: "/openapi.json", headers: a })
    ).json();
    expect(
      doc.paths[
        "/api/mail/accounts/{accountId}/messages/{messageId}/invitation"
      ],
    ).toBeDefined();
  });
});
