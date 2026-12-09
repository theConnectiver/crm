import { expect, test } from "@playwright/test";
import { account, actors, fixtureState, unique } from "./support.ts";

// CAL-3: the invitation to an outside guest is held in the approval queue and
// mailed (iMIP REQUEST) only once its owner approves, exactly once.

const people = actors();
const A = account("a");
const outside = "camille.martin@exemple.fr";
const create = () =>
  people.a.post(`/api/calendar/accounts/${A.id}/appointments`, {
    title: unique("Invitation"),
    start: "2026-12-03T09:00:00Z",
    end: "2026-12-03T10:00:00Z",
    participants: [{ email: outside, name: "Camille Martin" }],
  });

test("nothing is mailed before approval, one REQUEST after it", async () => {
  const before = (await fixtureState()).mailSubmissions;
  const created = await create();
  expect(created.status).toBe(201);
  const held = created.json<{
    invitationHeld: { pendingActionId: number; recipients: string[] };
  }>().invitationHeld;
  expect(held.recipients).toEqual([outside]);
  expect((await fixtureState()).mailSubmissions).toBe(before);

  const approved = await people.a.post(
    `/api/approvals/${held.pendingActionId}/approve`,
  );
  expect(approved.json<{ status: string }>().status).toBe("executed");
  expect((await fixtureState()).mailSubmissions).toBe(before + 1);

  const twice = await people.a.post(
    `/api/approvals/${held.pendingActionId}/approve`,
  );
  expect(twice.status).toBe(409);
  expect((await fixtureState()).mailSubmissions).toBe(before + 1);
});

test("a refused invitation sends nothing", async () => {
  const before = (await fixtureState()).mailSubmissions;
  const held = (await create()).json<{
    invitationHeld: { pendingActionId: number };
  }>().invitationHeld;

  const refused = await people.a.post(
    `/api/approvals/${held.pendingActionId}/reject`,
  );
  expect(refused.json<{ status: string }>().status).toBe("rejected");
  expect((await fixtureState()).mailSubmissions).toBe(before);
});
