import { afterEach, describe, expect, it } from "vitest";
import { runSequences } from "../src/sequences/engine.ts";
import { makeCalendarApp } from "./calendar-helpers.ts";

const DAY = 86_400_000;
let ctx: Awaited<ReturnType<typeof makeCalendarApp>> | undefined;
afterEach(async () => {
  await ctx?.close();
  ctx = undefined;
});

async function setup() {
  const c = (ctx = await makeCalendarApp());
  const ids = { contact: 0 };
  ids.contact = Number(
    c.db
      .prepare(
        "insert into contact_refs (stalwart_id, first_name, last_name) values ('camille', 'Camille', 'Martin')",
      )
      .run().lastInsertRowid,
  );
  const seq = await c.app.inject({
    method: "POST",
    url: "/api/sequences",
    headers: c.a.headers,
    payload: {
      name: "Relance",
      steps: [
        {
          dayOffset: 3,
          kind: "mail_draft",
          text: "Relancer",
          draft: "Bonjour Camille",
        },
        { dayOffset: 0, text: "Appeler" },
      ],
    },
  });
  const sequenceId = (seq.json() as { id: number }).id;
  const enroll = () =>
    c.app.inject({
      method: "POST",
      url: `/api/sequences/${sequenceId}/enroll`,
      headers: c.a.headers,
      payload: { contactId: ids.contact },
    });
  const tasks = () =>
    c.db
      .prepare(
        "select text, due_date from tasks where contact_id = ? order by id",
      )
      .all(ids.contact) as { text: string; due_date: string }[];
  const tick = () => c.app.automationScheduler.tick();
  return { ...c, sequenceId, enroll, tasks, tick };
}

describe("sequences", () => {
  it("creates each task when its day offset is reached and sends nothing", async () => {
    const s = await setup();
    const enrolled = await s.enroll();
    expect(enrolled.statusCode).toBe(201);
    const start = Date.now();
    runSequences(s.db, start + 1000);
    expect(s.tasks().map((t) => t.text)).toEqual(["Appeler"]);
    runSequences(s.db, start + 2 * DAY);
    expect(s.tasks()).toHaveLength(1);
    runSequences(s.db, start + 3 * DAY + 1000);
    runSequences(s.db, start + 4 * DAY);
    const texts = s.tasks().map((t) => t.text);
    expect(texts).toHaveLength(2);
    expect(texts[1]).toContain("Bonjour Camille");
    expect(texts[1]).toContain("rien n'est envoyé");
    const status = (
      s.db.prepare("select status from sequence_enrollments").get() as {
        status: string;
      }
    ).status;
    expect(status).toBe("completed");
  });

  it("rejects a double enrollment and requires a target", async () => {
    const s = await setup();
    expect((await s.enroll()).statusCode).toBe(201);
    expect((await s.enroll()).statusCode).toBe(400);
    const none = await s.app.inject({
      method: "POST",
      url: `/api/sequences/${s.sequenceId}/enroll`,
      headers: s.a.headers,
      payload: {},
    });
    expect(none.statusCode).toBe(400);
  });

  it("stops creating tasks after unenrolling", async () => {
    const s = await setup();
    const e = (await s.enroll()).json() as { id: number };
    const stop = await s.app.inject({
      method: "DELETE",
      url: `/api/sequences/enrollments/${e.id}`,
      headers: s.a.headers,
    });
    expect((stop.json() as { status: string }).status).toBe("stopped");
    await s.tick();
    expect(s.tasks()).toEqual([]);
  });
});
