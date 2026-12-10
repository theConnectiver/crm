import { expect, test } from "@playwright/test";
import {
  account,
  actors,
  fixtureState,
  freshAddress,
  unique,
} from "./support.ts";
import { mainNav, signInThroughPage } from "./ui.ts";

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

// The owner's whole path through the screens: define a sequence, enroll a
// contact, see the first task appear, unenroll. The scheduler turns a due step
// into a task once a minute, so the task is awaited with a poll, not a sleep.

test.describe("the sequence screens", () => {
  test.beforeEach(async ({ context }) => {
    await context.setExtraHTTPHeaders({ "x-forwarded-for": freshAddress() });
  });

  test("defines a 2-step sequence, enrolls Camille Martin, gets the first task and sends no mail", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const submissionsBefore = (await fixtureState()).mailSubmissions;
    const sequenceName = unique("Relance");
    const created = await a.call("POST", "/api/contacts", {
      json: {
        first_name: "Camille",
        last_name: unique("Martin sequences"),
        email_jsonb: [{ email: "camille.martin@exemple.fr", type: "Work" }],
      },
    });
    expect(created.status).toBe(201);
    const contactId = created.json<{ id: number }>().id;

    await signInThroughPage(page, account("a"));
    // Sign-in ends on the start page: open the screen through the menu so the
    // post-login redirect cannot overwrite the address.
    await mainNav(page)
      .getByRole("link", { name: "Séquences", exact: true })
      .click();
    await page.getByRole("button", { name: "Nouvelle séquence" }).click();
    await page.getByLabel("Nom de la séquence").fill(sequenceName);
    await page.getByLabel("Texte de la tâche").fill("Appeler Camille Martin");
    await page.getByRole("button", { name: "Ajouter une étape" }).click();
    await page.getByLabel("Type d'étape").nth(1).selectOption("mail_draft");
    await page.getByLabel("Jour (J+)").nth(1).fill("3");
    await page.getByLabel("Texte de la tâche").nth(1).fill("Relancer par mail");
    await page.getByLabel("Brouillon du mail").fill("Bonjour Camille");
    await page.getByRole("button", { name: "Enregistrer la séquence" }).click();
    await expect(page.getByText(sequenceName)).toBeVisible();

    await page.goto(`/#/contacts/${contactId}/show`);
    await page
      .getByRole("combobox", { name: "Séquence", exact: true })
      .selectOption({ label: sequenceName });
    await page.getByRole("button", { name: "Inscrire à la séquence" }).click();
    await expect(page.getByText(/prochaine étape le/)).toBeVisible();

    await expect
      .poll(
        async () =>
          (await a.call("GET", "/api/tasks"))
            .json<{ contact_id: number; text: string }[]>()
            .filter((t) => t.contact_id === contactId)
            .map((t) => t.text),
        { timeout: 20_000 },
      )
      .toEqual(["Appeler Camille Martin"]);

    await page.getByRole("button", { name: "Arrêter la séquence" }).click();
    await expect(page.getByText("Aucune séquence en cours.")).toBeVisible();
    expect((await fixtureState()).mailSubmissions).toBe(submissionsBefore);
  });
});
