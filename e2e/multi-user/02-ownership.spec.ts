import { expect, test } from "@playwright/test";
import { account, actors, unique } from "./support.ts";

// Ownership (P1): a record has an owner, everyone sees everything by default,
// and the owner filter only narrows what the list shows.

type Company = { id: number; name: string; owner_id: number | null };
type User = { id: number; email: string; role: string };

const people = actors();

async function userIds() {
  const list = (await people.root.get("/api/users")).json<User[]>();
  const id = (key: "root" | "a" | "b") =>
    list.find((u) => u.email === account(key).email)!.id;
  return { root: id("root"), a: id("a"), b: id("b") };
}

test("a new record belongs to its creator, and every user sees all of them", async () => {
  const ids = await userIds();
  const tag = unique("ownership");
  const made = {
    a: (
      await people.a.post("/api/companies", { name: `${tag} A` })
    ).json<Company>(),
    b: (
      await people.b.post("/api/companies", { name: `${tag} B` })
    ).json<Company>(),
    root: (
      await people.root.post("/api/companies", { name: `${tag} R` })
    ).json<Company>(),
  };
  expect(made.a.owner_id).toBe(ids.a);
  expect(made.b.owner_id).toBe(ids.b);
  expect(made.root.owner_id).toBe(ids.root);

  for (const who of Object.values(people)) {
    const list = (await who.get("/api/companies")).json<Company[]>();
    const ours = list.filter((c) => c.name.startsWith(tag)).map((c) => c.name);
    expect(ours.sort()).toEqual([`${tag} A`, `${tag} B`, `${tag} R`]);
  }
});

test("the owner filter narrows the list to one owner, whoever asks", async () => {
  const ids = await userIds();
  const tag = unique("filter");
  await people.a.post("/api/companies", { name: `${tag} of A` });
  await people.b.post("/api/companies", { name: `${tag} of B` });

  for (const asker of [people.a, people.b, people.root]) {
    const ofA = (await asker.get(`/api/companies?owner_id=${ids.a}`)).json<
      Company[]
    >();
    expect(
      ofA.filter((c) => c.name.startsWith(tag)).map((c) => c.name),
    ).toEqual([`${tag} of A`]);
    expect(ofA.every((c) => c.owner_id === ids.a)).toBe(true);
  }
  const summary = (
    await people.b.get(`/api/companies_summary?owner_id=${ids.b}`)
  ).json<{ name: string; owner_email: string }[]>();
  expect(summary.find((c) => c.name === `${tag} of B`)?.owner_email).toBe(
    account("b").email,
  );
});

test("a record can be handed to another user, and an unknown owner is refused", async () => {
  const ids = await userIds();
  const created = (
    await people.a.post("/api/deals", { name: unique("deal"), stage: "lead" })
  ).json<{ id: number; owner_id: number }>();
  expect(created.owner_id).toBe(ids.a);

  const handed = await people.a.patch(`/api/deals/${created.id}`, {
    owner_id: ids.b,
  });
  expect(handed.status).toBe(200);
  expect(handed.json<{ owner_id: number }>().owner_id).toBe(ids.b);

  const refused = await people.a.patch(`/api/deals/${created.id}`, {
    owner_id: 999_999,
  });
  expect(refused.status).toBe(400);
});

test("contacts are one shared book: every user gets the same list", async () => {
  const lists = await Promise.all(
    Object.values(people).map(async (who) => {
      const answer = await who.get("/api/contacts");
      expect(answer.status).toBe(200);
      return answer.text;
    }),
  );
  expect(new Set(lists).size).toBe(1);
});
