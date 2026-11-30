import { expect, test } from "@playwright/test";
import {
  account,
  actors,
  fixtureGet,
  fixtureState,
  unique,
} from "./support.ts";

// An appointment with guests (ADR-013): the CRM writes the event in the
// organizer's calendar over CalDAV and Stalwart invites the local guest. The
// CRM itself sends no mail. The guest outside the platform is not mailed here.

const people = actors();
const A = account("a");
const B = account("b");
const base = (acc: string) => `/api/calendar/accounts/${acc}`;

type Appointment = {
  uid: string;
  title: string;
  status: string;
  organizer: string;
  participants: { email: string; status: string; internal: boolean }[];
};

test("A organizes an appointment with an internal guest and an outside guest", async () => {
  const before = await fixtureState();
  const title = unique("Kick-off");
  const outside = "guest@outside.test";

  const created = await people.a.post(`${base(A.id)}/appointments`, {
    title,
    start: "2026-12-01T09:00:00Z",
    end: "2026-12-01T10:00:00Z",
    location: "Room 1",
    participants: [{ email: B.email, name: "Bea" }, { email: outside }],
  });
  expect(created.status).toBe(201);
  const appointment = created.json<Appointment>();
  expect(appointment).toMatchObject({
    title,
    status: "confirmed",
    organizer: A.email,
  });
  expect(
    appointment.participants.map((p) => [p.email, p.internal, p.status]),
  ).toEqual([
    [B.email, true, "needs-action"],
    [outside, false, "needs-action"],
  ]);

  // Stalwart (here the fixture) invites B and holds the event in B's calendar.
  const state = await fixtureState();
  const invited = state.davInvitations.filter((i) => i.uid === appointment.uid);
  expect(invited).toEqual([
    { to: B.email, uid: appointment.uid, kind: "invite" },
  ]);
  const copy = await fixtureGet<{ text: string | null }>(
    `/__fixture/dav-event?account=${B.id}&uid=${appointment.uid}`,
  );
  expect(copy.text).toContain(`SUMMARY:${title}`);
  // The outside guest is in the event; the CRM mails nobody itself.
  expect(
    state.externalAttendees.filter((e) => e.uid === appointment.uid),
  ).toEqual([{ uid: appointment.uid, email: outside }]);
  expect(state.mailSubmissions).toBe(before.mailSubmissions);

  // The organizer reads it back; B cannot read it through A's account.
  const read = await people.a.get(
    `${base(A.id)}/appointments/${appointment.uid}`,
  );
  expect(read.status).toBe(200);
  expect(read.json<Appointment>().title).toBe(title);
  const crossed = await people.b.get(
    `${base(A.id)}/appointments/${appointment.uid}`,
  );
  expect(crossed.status).toBe(403);
});

test("the organizer cancels it once and the guests are told", async () => {
  const created = await people.a.post(`${base(A.id)}/appointments`, {
    title: unique("To cancel"),
    start: "2026-12-02T09:00:00Z",
    end: "2026-12-02T10:00:00Z",
    participants: [{ email: B.email }],
  });
  const { uid } = created.json<Appointment>();

  const cancelled = await people.a.post(
    `${base(A.id)}/appointments/${uid}/cancel`,
  );
  expect(cancelled.status).toBe(200);
  expect(cancelled.json<Appointment>().status).toBe("cancelled");
  expect(
    (await fixtureState()).davInvitations.filter((i) => i.uid === uid),
  ).toEqual([
    { to: B.email, uid, kind: "invite" },
    { to: B.email, uid, kind: "cancel" },
  ]);

  // B cannot cancel A's appointment.
  const refused = await people.b.post(
    `${base(A.id)}/appointments/${uid}/cancel`,
  );
  expect(refused.status).toBe(403);
});
