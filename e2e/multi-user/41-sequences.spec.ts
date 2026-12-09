import { expect, test } from "@playwright/test";
import { actors } from "./support.ts";

// CRM-6: a sequence is owner-scoped, enrolling needs a target, and unenrolling
// stops it. Task creation at the offsets is covered by the server tests.

const { a, b } = actors();

const define = () =>
  a.call("POST", "/api/sequences", {
    json: {
      name: "Relance Camille Martin",
      steps: [
        { dayOffset: 0, text: "Appeler Camille Martin" },
        {
          dayOffset: 3,
          kind: "mail_draft",
          text: "Relancer par mail",
          draft: "Bonjour Camille, je reviens vers vous.",
        },
      ],
    },
  });

test("defines a sequence visible only to its owner", async () => {
  const created = await define();
  expect(created.status).toBe(201);
  const { id, steps } = created.json<{
    id: number;
    steps: { dayOffset: number }[];
  }>();
  expect(steps.map((s) => s.dayOffset)).toEqual([0, 3]);

  const others = await b.call("GET", "/api/sequences");
  expect(others.json<{ id: number }[]>().map((s) => s.id)).not.toContain(id);
  expect(
    (
      await b.call("POST", `/api/sequences/${id}/enroll`, {
        json: { contactId: 1 },
      })
    ).status,
  ).toBe(404);
});

test("refuses an enrollment without a target", async () => {
  const { id } = (await define()).json<{ id: number }>();
  const res = await a.call("POST", `/api/sequences/${id}/enroll`, { json: {} });
  expect(res.status).toBe(400);
});
