import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import { SESSION_COOKIE } from "../src/auth/session.ts";
import type { Db } from "../src/db/open.ts";
import type { FastifyInstance } from "fastify";
import {
  detectFrenchAppointments,
  MAX_TEXT_CHARS,
} from "../src/intake/frenchAppointments.ts";
import { parisIso } from "../src/intake/parisTime.ts";
import { makeBareApp } from "./helpers.ts";
import {
  defaultMailAccounts,
  startFakeMailServer,
  type FakeMailServer,
} from "./fixtures/jmap-mail-server.ts";

type Entry = {
  id: string;
  set: "corpus" | "heldout";
  text: string;
  kind: "timed" | "negative" | "excluded";
  expected: string | null;
  place?: string;
};
const fixture = JSON.parse(
  readFileSync(
    new URL("./fixtures/fr-appointments.json", import.meta.url),
    "utf8",
  ),
) as { referenceDate: string; entries: Entry[] };
const REF = new Date(fixture.referenceDate);
const detect = (text: string, referenceDate = REF) =>
  detectFrenchAppointments(text, { referenceDate });

/** The card of a sentence is its first candidate, as the reader shows it. */
function measure(set: Entry["set"]) {
  let cards = 0;
  let correct = 0;
  let exactTime = 0;
  let timed = 0;
  let recalled = 0;
  let negatives = 0;
  let negativeCards = 0;
  for (const e of fixture.entries.filter((x) => x.set === set)) {
    if (e.kind === "excluded") continue;
    const card = detect(e.text)[0];
    if (card) cards++;
    if (e.kind === "negative") {
      negatives++;
      if (card) negativeCards++;
      continue;
    }
    timed++;
    if (card) recalled++;
    if (card?.start.slice(0, 16) === e.expected) {
      correct++;
      exactTime++;
    }
  }
  return {
    cards,
    correct,
    exactTime,
    timed,
    recalled,
    negatives,
    negativeCards,
  };
}

describe("French appointment detection: gates", () => {
  for (const set of ["corpus", "heldout"] as const) {
    const label = set === "corpus" ? "corpus" : "held-out set";
    const m = measure(set);
    const pct = (a: number, b: number) => (100 * a) / b;

    it(`${label}: at least 95 % of the cards shown are right`, () => {
      console.warn(
        `${label}: precision ${pct(m.correct, m.cards).toFixed(1)} % (${m.correct}/${m.cards})`,
      );
      expect(pct(m.correct, m.cards)).toBeGreaterThanOrEqual(95);
    });

    it(`${label}: finds at least 85 % of the ${m.timed} timed appointments`, () => {
      console.warn(
        `${label}: recall ${pct(m.recalled, m.timed).toFixed(1)} % (${m.recalled}/${m.timed}); exact ${pct(m.correct, m.timed).toFixed(1)} %`,
      );
      expect(pct(m.recalled, m.timed)).toBeGreaterThanOrEqual(85);
      expect(m.timed).toBe(set === "corpus" ? 27 : 60);
    });

    it(`${label}: gives the exact time on at least 95 % of the right cards`, () => {
      const rightDay = fixture.entries
        .filter((e) => e.set === set && e.kind === "timed")
        .map((e) => ({ e, card: detect(e.text)[0] }))
        .filter(
          ({ e, card }) =>
            card && card.start.slice(0, 10) === e.expected!.slice(0, 10),
        );
      const exact = rightDay.filter(
        ({ e, card }) => card!.start.slice(0, 16) === e.expected,
      ).length;
      console.warn(
        `${label}: exact time ${pct(exact, rightDay.length).toFixed(1)} % (${exact}/${rightDay.length})`,
      );
      expect(pct(exact, rightDay.length)).toBeGreaterThanOrEqual(95);
    });

    it(`${label}: shows no card on any of the ${m.negatives} negatives`, () => {
      const offenders = fixture.entries
        .filter((e) => e.set === set && e.kind === "negative")
        .filter((e) => detect(e.text).length > 0)
        .map((e) => e.text);
      expect(offenders).toEqual([]);
    });
  }

  it("reads the place of the sentences that name one", () => {
    const withPlace = fixture.entries.filter(
      (e) => e.kind === "timed" && e.place,
    );
    const right = withPlace.filter((e) => detect(e.text)[0]?.place === e.place);
    console.warn(`place hint ${right.length}/${withPlace.length}`);
    expect(right.length / withPlace.length).toBeGreaterThanOrEqual(0.9);
  });
});

describe("French appointment detection: behavior", () => {
  it("returns the other slot of a two-slot proposal after the first", () => {
    const all = detect("Je vous propose jeudi 14h ou vendredi 16h");
    expect(all.map((c) => c.start)).toEqual([
      "2026-12-10T14:00:00+01:00",
      "2026-12-04T16:00:00+01:00",
    ]);
    expect(all.every((c) => c.allDay === false)).toBe(true);
  });

  it("keeps the end of a time range and the sentence it comes from", () => {
    const text =
      "Bonjour.\nAtelier jeudi 17 décembre de 14h à 16h en salle B12.";
    const [c] = detect(text);
    expect(c?.start).toBe("2026-12-17T14:00:00+01:00");
    expect(c?.end).toBe("2026-12-17T16:00:00+01:00");
    expect(c?.place).toBe("salle B12");
    expect(text.slice(c!.sourceSpan.start, c!.sourceSpan.end)).toBe(
      c!.sourceSpan.text,
    );
  });

  it("uses the summer offset in summer and reads days from the message date", () => {
    const [c] = detect(
      "Rdv jeudi 2 juillet 2026 à 9h30",
      new Date("2026-06-20T08:00:00Z"),
    );
    expect(c?.start).toBe("2026-07-02T09:30:00+02:00");
    const [d] = detect("rdv demain à 9h", new Date("2027-03-27T12:00:00Z"));
    expect(d?.start).toBe("2027-03-28T09:00:00+02:00");
    expect(
      parisIso({ year: 2026, month: 12, day: 1, hour: 9, minute: 0 }),
    ).toBe("2026-12-01T09:00:00+01:00");
  });

  it("refuses a time that is already past for the clock given", () => {
    const stale = detectFrenchAppointments("Rdv le 12 décembre 2026 à 10h", {
      referenceDate: REF,
      now: new Date("2027-01-10T00:00:00Z"),
    });
    expect(stale).toEqual([]);
  });

  it("ignores quoted lines, the signature and the quoted reply", () => {
    const text = [
      "Merci, je confirme.",
      "> Rdv mardi à 14h au bureau",
      "-- ",
      "Rdv lundi à 9h",
    ].join("\n");
    expect(detect(text)).toEqual([]);
    const reply =
      "Ok pour moi.\nLe 3 déc. 2026, Paul a écrit :\nRdv mardi à 14h";
    expect(detect(reply)).toEqual([]);
  });

  it("reads a sentence the same way wherever the quoted block sits", () => {
    const text = "> ancien\nRdv mardi à 14h";
    const [c] = detect(text);
    expect(text.slice(c!.sourceSpan.start, c!.sourceSpan.end)).toBe(
      "Rdv mardi à 14h",
    );
  });
});

/** Best of three runs: a loaded CI machine slows a run, never speeds it up. */
function fastestMs(run: () => unknown): number {
  let best = Infinity;
  for (let i = 0; i < 3; i++) {
    const started = performance.now();
    run();
    best = Math.min(best, performance.now() - started);
  }
  return best;
}
const fill = (sentences: string[]) => {
  const body = sentences.join(". ");
  return (body + "\n").repeat(Math.ceil(MAX_TEXT_CHARS / body.length));
};

describe("French appointment detection: speed and hostile input", () => {
  it("parses a full 64 KB body in under 200 ms", () => {
    const mixed = fill(fixture.entries.map((e) => e.text));
    const refused = fill(
      fixture.entries.filter((e) => e.kind === "negative").map((e) => e.text),
    );
    for (const text of [mixed, refused]) {
      expect(text.length).toBeGreaterThanOrEqual(MAX_TEXT_CHARS);
      const elapsed = fastestMs(() => detect(text));
      console.warn(`64 KB body: ${elapsed.toFixed(1)} ms`);
      expect(elapsed).toBeLessThan(200);
    }
    expect(detect(mixed).length).toBeLessThanOrEqual(5);
  });

  it("stays under 100 ms on pathological 100 KB inputs", () => {
    const inputs = [
      "9h ".repeat(40_000),
      "à 10 h 15 mardi ".repeat(8_000),
      "mardi ".repeat(20_000) + "à 14h",
      "1".repeat(100_000) + "h",
      "> rdv mardi 14h\n".repeat(7_000),
    ];
    for (const input of inputs) {
      expect(fastestMs(() => detect(input))).toBeLessThan(100);
    }
  });
});

describe("appointment detection route", () => {
  let current:
    { app: FastifyInstance; db: Db; server: FakeMailServer } | undefined;
  afterEach(async () => {
    await current?.app.close();
    current?.db.close();
    await current?.server.close();
    current = undefined;
  });

  const message = (id: string, box: string, text: string, extra = {}) => ({
    id,
    threadId: `t-${id}`,
    mailboxIds: { [box]: true },
    keywords: {},
    subject: "Rdv",
    receivedAt: "2099-01-05T08:00:00Z",
    from: [{ name: null, email: "p@example.test" }],
    htmlBody: [{ partId: "1", type: "text/plain" }],
    textBody: [{ partId: "1", type: "text/plain" }],
    bodyValues: { "1": { value: text } },
    attachments: [],
    ...extra,
  });

  async function setup() {
    const accounts = defaultMailAccounts();
    accounts["acc-a"]!.emails.push(
      message(
        "a-rdv",
        "a-inbox",
        "Rendez-vous le 12 janvier 2099 à 14h au bureau",
      ),
      message("a-none", "a-inbox", "Bonne journée"),
      message("a-html", "a-inbox", "", {
        htmlBody: [{ partId: "2", type: "text/html" }],
        textBody: [{ partId: "2", type: "text/html" }],
        bodyValues: { "2": { value: "<p>Rdv le 12 janvier 2099 à 14h</p>" } },
      }),
      message("a-old", "a-inbox", "Rdv le 3 mars 2020 à 10h", {
        receivedAt: "2020-03-01T08:00:00Z",
      }),
    );
    accounts["acc-b"]!.emails.push(
      message("b-secret", "b-inbox", "Rdv le 13 janvier 2099 à 9h"),
    );
    const server = await startFakeMailServer({ accounts });
    const { app, db } = await makeBareApp(
      { STALWART_INTERNAL_URL: server.origin, STALWART_ADMIN_KEY: server.key },
      { requestsPerMinute: 10_000, authFailuresPerMinute: 10_000 },
    );
    current = { app, db, server };
    const user = (n: string) => {
      db.prepare(
        "insert into users (stalwart_account_id, email, role, created_at) values (?, ?, 'user', 0)",
      ).run(`acc-${n}`, `${n}@example.test`);
      return {
        cookie: `${SESSION_COOKIE}=${app.sessions.create({ subject: `acc-${n}`, email: `${n}@example.test` })}`,
        "sec-fetch-site": "same-origin",
      };
    };
    const a = user("a");
    const b = user("b");
    await app.ready();
    const call = (
      method: "GET" | "POST",
      headers: Record<string, string>,
      id: string,
      account = "acc-a",
    ) =>
      app.inject({
        method,
        url: `/api/mail/accounts/${account}/messages/${id}/appointments`,
        headers,
      });
    return { app, a, b, call };
  }

  it("returns the appointment of a message on GET and on POST", async () => {
    const { a, call } = await setup();
    for (const method of ["GET", "POST"] as const) {
      const res = await call(method, a, "a-rdv");
      expect(res.statusCode).toBe(200);
      expect(res.headers["cache-control"]).toBe("private, no-store");
      const [c] = res.json().candidates;
      expect(c).toMatchObject({
        start: "2099-01-12T14:00:00+01:00",
        allDay: false,
        place: "bureau",
      });
    }
  });

  it("answers an empty list for a message with no appointment, an HTML-only one and a past one", async () => {
    const { a, call } = await setup();
    for (const id of ["a-none", "a-html", "a-old"]) {
      const res = await call("GET", a, id);
      expect(res.statusCode).toBe(200);
      expect(res.json().candidates).toEqual([]);
    }
  });

  it("answers 404 for an unknown message and for another user's message, 403 on another account", async () => {
    const { a, b, call } = await setup();
    expect((await call("GET", a, "nope")).statusCode).toBe(404);
    // B's message id read through A's own account does not exist there.
    expect((await call("GET", a, "b-secret")).statusCode).toBe(404);
    expect((await call("POST", a, "b-secret")).statusCode).toBe(404);
    expect((await call("GET", a, "b-secret", "acc-b")).statusCode).toBe(403);
    // And B still reads their own.
    const own = await call("GET", b, "b-secret", "acc-b");
    expect(own.json().candidates[0].start).toBe("2099-01-13T09:00:00+01:00");
  });

  it("answers 401 without a session and 400 for a bad id", async () => {
    const { app, a, call } = await setup();
    const anon = await app.inject({
      url: "/api/mail/accounts/acc-a/messages/a-rdv/appointments",
    });
    expect(anon.statusCode).toBe(401);
    expect((await call("GET", a, "a%2Fb")).statusCode).toBe(400);
  });

  it("logs a dismissal once in intake_log, hides the suggestion and brings it back when cleared", async () => {
    const { app, a, call } = await setup();
    const url = "/api/mail/accounts/acc-a/messages/a-rdv/appointments/outcome";
    const rows = () =>
      current!.db
        .prepare(
          "select kind, action, event_id from intake_log where message_id = 'a-rdv'",
        )
        .all();

    for (let i = 0; i < 2; i++) {
      const res = await app.inject({
        method: "POST",
        url,
        headers: a,
        payload: { action: "dismissed" },
      });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({ outcome: "dismissed" });
    }
    expect(rows()).toEqual([
      { kind: "suggestion", action: "dismissed", event_id: null },
    ]);
    const hidden = (await call("GET", a, "a-rdv")).json();
    expect(hidden.candidates).toEqual([]);
    expect(hidden.outcome).toBe("dismissed");

    const cleared = await app.inject({ method: "DELETE", url, headers: a });
    expect(cleared.statusCode).toBe(204);
    expect(rows()).toEqual([]);
    const back = (await call("GET", a, "a-rdv")).json();
    expect(back.outcome).toBeNull();
    expect(back.candidates).toHaveLength(1);
  });

  it("keeps the event uid of an added suggestion and rejects a bad action", async () => {
    const { app, a } = await setup();
    const url = "/api/mail/accounts/acc-a/messages/a-rdv/appointments/outcome";

    const added = await app.inject({
      method: "POST",
      url,
      headers: a,
      payload: { action: "inserted", eventId: "u1@crm" },
    });
    expect(added.json()).toEqual({ outcome: "inserted" });
    expect(
      current!.db
        .prepare(
          "select action, event_id from intake_log where message_id = 'a-rdv'",
        )
        .all(),
    ).toEqual([{ action: "inserted", event_id: "u1@crm" }]);

    const bad = await app.inject({
      method: "POST",
      url,
      headers: a,
      payload: { action: "suggested" },
    });
    expect(bad.statusCode).toBe(400);
  });

  it("answers 403 on another account, 401 without a session, and never shares an outcome between users", async () => {
    const { app, a, b, call } = await setup();
    const own = "/api/mail/accounts/acc-a/messages/a-rdv/appointments/outcome";

    expect(
      (
        await app.inject({
          method: "POST",
          url: own,
          headers: b,
          payload: { action: "dismissed" },
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (await app.inject({ method: "DELETE", url: own, headers: b })).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          method: "POST",
          url: own,
          payload: { action: "dismissed" },
        })
      ).statusCode,
    ).toBe(401);

    await app.inject({
      method: "POST",
      url: own,
      headers: a,
      payload: { action: "dismissed" },
    });
    // B's own message of the same id space is unaffected by A's row.
    const bOwn = await call("GET", b, "b-secret", "acc-b");
    expect(bOwn.json().outcome).toBeNull();
    expect(bOwn.json().candidates).toHaveLength(1);
  });
});
