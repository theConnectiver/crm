import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { CoreAdminContext } from "ra-core";

import { i18nProvider } from "../providers/commons/i18nProvider";
import { AssistantPage } from "./AssistantPage";
import type { AssistantTask, AssistantTasksApi } from "./assistantTasksApi";

const task = (over: Partial<AssistantTask> = {}): AssistantTask => ({
  id: 1,
  task: "Qui doit être relancé ?",
  status: "done",
  createdAt: 1,
  finishedAt: 2,
  answer: "Camille Martin.",
  error: null,
  trace: {
    steps: [
      { kind: "tool", name: "list_contacts", isError: false },
      {
        kind: "tool",
        name: "delete_contact",
        isError: false,
        pendingActionId: 7,
      },
    ],
  },
  heldActions: [7],
  ...over,
});

const fakeApi = (
  over: Partial<AssistantTasksApi> = {},
  seed: AssistantTask[] = [],
): AssistantTasksApi => ({
  list: async () => ({ enabled: true, tasks: seed }),
  ask: async (text) => task({ task: text, heldActions: [], trace: null }),
  ...over,
});

const renderPage = (api: AssistantTasksApi) =>
  render(
    <CoreAdminContext i18nProvider={i18nProvider}>
      <AssistantPage api={api} />
    </CoreAdminContext>,
  );

describe("Assistant panel", () => {
  beforeEach(async () => {
    await i18nProvider.changeLocale("fr");
  });
  afterEach(async () => {
    await i18nProvider.changeLocale("en");
  });

  it("shows the steps of a question and a link to the held action", async () => {
    await renderPage(fakeApi({}, [task()]));
    await expect
      .element(page.getByText("Outil utilisé : consultation d'une liste"))
      .toBeVisible();
    await expect
      .element(page.getByText("Action n° 7 en attente de votre accord"))
      .toBeVisible();
    const link = page.getByRole("link", {
      name: "Ouvrir l'action n° 7 dans À valider",
    });
    await expect.element(link).toBeVisible();
    expect(link.element().getAttribute("href")).toMatch(/\/approvals$/);
  });

  it("queues the question typed by the person", async () => {
    const asked: string[] = [];
    await renderPage(
      fakeApi({
        ask: async (t) => (
          asked.push(t),
          task({ task: t, heldActions: [], trace: null })
        ),
      }),
    );
    await page.getByLabelText("Votre demande").fill("Résume mes tâches");
    await page.getByRole("button", { name: "Envoyer la demande" }).click();
    await expect.element(page.getByText("Résume mes tâches")).toBeVisible();
    expect(asked).toEqual(["Résume mes tâches"]);
  });

  it("says the assistant is disabled and offers no ask", async () => {
    await renderPage(
      fakeApi({ list: async () => ({ enabled: false, tasks: [] }) }),
    );
    await expect
      .element(page.getByText("L'assistant est désactivé"))
      .toBeVisible();
    expect(
      page.getByRole("button", { name: "Envoyer la demande" }).elements(),
    ).toHaveLength(0);
  });

  it("shows the precise French message of a failed task", async () => {
    await renderPage(
      fakeApi({}, [
        task({ status: "failed", error: "fetch failed", answer: null }),
      ]),
    );
    await expect
      .element(
        page.getByText(
          "Le modèle est injoignable. Vérifiez sa connexion, puis réessayez.",
        ),
      )
      .toBeVisible();
  });

  it("shows the unreachable-model message for a refused connection", async () => {
    await renderPage(
      fakeApi({}, [
        task({
          status: "failed",
          error: "The model could not be reached.",
          answer: null,
        }),
      ]),
    );
    await expect
      .element(
        page.getByText(
          "Le modèle est injoignable. Vérifiez sa connexion, puis réessayez.",
        ),
      )
      .toBeVisible();
  });

  it("shows a French message for a server error, never the English text", async () => {
    await renderPage(
      fakeApi({
        ask: async () => {
          throw new Error("Too many assistant tasks are waiting.");
        },
      }),
    );
    await page.getByLabelText("Votre demande").fill("Bonjour");
    await page.getByRole("button", { name: "Envoyer la demande" }).click();
    await expect
      .element(
        page.getByText(
          "Trop de demandes sont en attente. Patientez, puis réessayez.",
        ),
      )
      .toBeVisible();
  });
});
