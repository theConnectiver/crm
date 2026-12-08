import { expect, test } from "@playwright/test";
import { account, actors, markStalwartLog, type Api } from "./support.ts";

// A user reaches their own mailbox, calendar and devices and nobody else's: the
// guard answers 403 before Stalwart is asked. The super-admin reaches all.
// Contacts are the one shared book (decision D5), so there is no per-user
// contact space to refuse: the shared list is checked in 02-ownership.

const people = actors();
const A = account("a").id;
const B = account("b").id;

type Probe = { method: string; path: string; json?: unknown };
const probes = (acc: string): Probe[] => [
  { method: "GET", path: `/api/mail/accounts/${acc}/mailboxes` },
  { method: "GET", path: `/api/mail/accounts/${acc}/messages?mailboxId=x` },
  { method: "GET", path: `/api/mail/accounts/${acc}/blobs/blob1` },
  { method: "GET", path: `/api/mail/accounts/${acc}/identities` },
  { method: "GET", path: `/api/mail/accounts/${acc}/recipients?q=a` },
  {
    method: "POST",
    path: `/api/mail/accounts/${acc}/mailboxes`,
    json: { name: "X" },
  },
  {
    method: "POST",
    path: `/api/mail/accounts/${acc}/send`,
    json: { to: [{ email: "x@example.test" }], subject: "s", text: "t" },
  },
  { method: "GET", path: `/api/calendar/accounts/${acc}/calendars` },
  { method: "GET", path: `/api/calendar/accounts/${acc}/events` },
  { method: "GET", path: `/api/calendar/accounts/${acc}/appointments` },
  {
    method: "POST",
    path: `/api/calendar/accounts/${acc}/events`,
    json: {
      calendarId: `${acc}-cal`,
      title: "Probe",
      start: "2026-12-01T09:00:00",
    },
  },
  { method: "GET", path: `/api/phones/app-passwords/${acc}` },
  {
    method: "POST",
    path: `/api/phones/app-passwords/${acc}`,
    json: { description: "Probe" },
  },
];

async function refused(who: Api, acc: string) {
  for (const probe of probes(acc)) {
    const answer = await who.call(probe.method, probe.path, {
      json: probe.json,
    });
    expect(answer.status, `${probe.method} ${probe.path}`).toBe(403);
  }
}

test("A is refused every route of B's account, and B every route of A's, without Stalwart being asked", async () => {
  const { callsAbout, unattributedCalls, adminCalls, serviceCalls } =
    await markStalwartLog();
  await refused(people.a, B);
  await refused(people.b, A);
  expect(await callsAbout(B)).toBe(0);
  expect(await unattributedCalls()).toBe(0);
  expect(await adminCalls()).toBe(0);
  expect(await serviceCalls()).toBe(0);
  expect(await callsAbout(A)).toBe(0);
});

test("a disguised account id does not get through", async () => {
  const { callsAbout, unattributedCalls, adminCalls, serviceCalls } =
    await markStalwartLog();
  for (const id of [
    "ACC-B",
    "acc%2Db",
    "acc%2dB",
    "%61cc-b",
    "acc-b%20",
    "acc-a,acc-b",
  ]) {
    const answer = await people.a.get(`/api/mail/accounts/${id}/mailboxes`);
    expect(answer.status, id).toBe(403);
  }
  // The account is the one in the path: a query parameter cannot change it.
  for (const query of ["accountId=acc-a", "accountId=acc-a&accountId=acc-b"]) {
    const answer = await people.a.get(
      `/api/mail/accounts/${B}/mailboxes?${query}`,
    );
    expect(answer.status, query).toBe(403);
  }
  expect(await callsAbout(B)).toBe(0);
  expect(await unattributedCalls()).toBe(0);
  expect(await adminCalls()).toBe(0);
  expect(await serviceCalls()).toBe(0);
});

test("each user sees only their own mailbox and calendar", async () => {
  const mineA = await people.a.get(`/api/mail/accounts/${A}/mailboxes`);
  expect(mineA.status).toBe(200);
  expect(mineA.json<{ id: string }[]>().map((m) => m.id)).toContain("a-inbox");
  expect(mineA.text).not.toContain("b-inbox");

  const inboxB = await people.b.get(
    `/api/mail/accounts/${B}/messages?mailboxId=b-inbox`,
  );
  expect(inboxB.status).toBe(200);
  expect(inboxB.text).toContain("Private to B");
  expect(inboxB.text).not.toContain("Quote for A");

  // B's message, asked through A's own account: not found, and never its content.
  const crossed = await people.a.get(
    `/api/mail/accounts/${A}/messages/b-m1/content`,
  );
  expect(crossed.status).not.toBe(200);
  expect(crossed.text).not.toContain("Only B");

  // The account lists hold the caller's account and no other.
  for (const [who, own] of [
    [people.a, A],
    [people.b, B],
  ] as const) {
    for (const list of ["/api/mail/accounts", "/api/calendar/accounts"]) {
      const accounts = (await who.get(list)).json<{ accountId: string }[]>();
      expect(
        accounts.map((x) => x.accountId),
        list,
      ).toEqual([own]);
    }
  }
});

test("the super-admin reaches every mailbox and calendar", async () => {
  for (const acc of [A, B]) {
    for (const path of [
      `/api/mail/accounts/${acc}/mailboxes`,
      `/api/calendar/accounts/${acc}/calendars`,
      `/api/phones/app-passwords/${acc}`,
    ]) {
      expect((await people.root.get(path)).status, path).toBe(200);
    }
  }
});

test("a request without a session is a 401, not a 403", async () => {
  const anonymous = await people.a.get(`/api/mail/accounts/${A}/mailboxes`, {
    anonymous: true,
  });
  expect(anonymous.status).toBe(401);
});
