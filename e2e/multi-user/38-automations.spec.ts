import { expect, test } from "@playwright/test";
import { actors } from "./support.ts";

// CRM-2: automations are owner-scoped, a webhook can only target a host the
// operator allowed (none in this stack), and the signing secret is returned
// once. The signed call itself is covered by the server tests.

const { a, b, root } = actors();

test("refuses a webhook to a host outside the allowlist", async () => {
  const res = await a.call("POST", "/api/automations", {
    json: {
      name: "Vers un site externe",
      trigger: "contact.created",
      action: "webhook",
      url: "https://hooks.exemple.fr/in",
    },
  });
  expect(res.status).toBe(400);
});

test("creates a task rule, scoped to its owner, and disables it", async () => {
  const created = await a.call("POST", "/api/automations", {
    json: {
      name: "Relance Camille Martin",
      trigger: "contact.created",
      action: "create_task",
      taskText: "Appeler camille.martin@exemple.fr",
      taskDueDays: 2,
    },
  });
  expect(created.status).toBe(201);
  const { id, secret } = created.json<{ id: number; secret: string | null }>();
  expect(secret).toBeNull();

  const others = await b.call("GET", "/api/automations");
  expect(others.json<{ id: number }[]>().map((r) => r.id)).not.toContain(id);
  expect(
    (await b.call("GET", `/api/automations/${id}/deliveries`)).status,
  ).toBe(404);

  const off = await root.call("PATCH", `/api/automations/${id}`, {
    json: { enabled: false },
  });
  expect(off.json<{ enabled: boolean }>().enabled).toBe(false);
});
