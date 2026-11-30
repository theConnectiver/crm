import { expect, test } from "@playwright/test";
import { account, actors, fixtureGet } from "./support.ts";

// App passwords (AP1): a phone's own secret, shown once, revoked in one call.
// The fixture answers for Stalwart: it says whether the secret still opens the account.

const people = actors();
const A = account("a");
const B = account("b");
const base = (acc: string) => `/api/phones/app-passwords/${acc}`;

const accepted = async (acc: string, secret: string) =>
  (
    await fixtureGet<{ accepted: boolean }>(
      `/__fixture/app-password-accepted?account=${acc}&secret=${encodeURIComponent(secret)}`,
    )
  ).accepted;

test("A creates an app password, sees its secret once, then revokes it", async () => {
  const created = await people.a.post(base(A.id), {
    description: "Phone of A",
  });
  expect(created.status).toBe(201);
  expect(created.headers.get("cache-control")).toBe("no-store");
  const made = created.json<{ id: string; secret: string }>();
  expect(made.secret.length).toBeGreaterThan(8);
  expect(await accepted(A.id, made.secret)).toBe(true);

  // Listed by name and date: the secret is never shown again.
  const list = await people.a.get(base(A.id));
  expect(list.status).toBe(200);
  expect(
    list.json<{ id: string; description: string }[]>().map((d) => d.id),
  ).toContain(made.id);
  expect(list.text).not.toContain(made.secret);

  const revoked = await people.a.delete(`${base(A.id)}/${made.id}`);
  expect(revoked.status).toBe(204);
  expect(await accepted(A.id, made.secret)).toBe(false);
  const after = await people.a.get(base(A.id));
  expect(after.json<{ id: string }[]>().map((d) => d.id)).not.toContain(
    made.id,
  );
});

test("B cannot list, create or revoke on A's account, and A's password stays valid", async () => {
  const made = (await people.a.post(base(A.id), { description: "Kept" })).json<{
    id: string;
    secret: string;
  }>();
  try {
    expect((await people.b.get(base(A.id))).status).toBe(403);
    expect((await people.b.post(base(A.id), { description: "x" })).status).toBe(
      403,
    );
    expect((await people.b.delete(`${base(A.id)}/${made.id}`)).status).toBe(
      403,
    );
    expect(await accepted(A.id, made.secret)).toBe(true);
  } finally {
    await people.a.delete(`${base(A.id)}/${made.id}`);
  }
  // B's own account is B's to manage.
  expect((await people.b.get(base(B.id))).status).toBe(200);
});

test("revoking a password the account does not have is a 404", async () => {
  expect((await people.a.delete(`${base(A.id)}/nope`)).status).toBe(404);
});
