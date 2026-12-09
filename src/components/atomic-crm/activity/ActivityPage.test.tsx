import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { CoreAdminContext } from "ra-core";

import { Toaster } from "@/components/ui/sonner";

import { i18nProvider } from "../providers/commons/i18nProvider";
import { ActivityPage } from "./ActivityPage";
import type { AuditApi, AuditItem } from "./auditApi";

const entry = (over: Partial<AuditItem>): AuditItem => ({
  id: 1,
  at: "2026-12-01T09:30:00Z",
  actor: "session:ada@example.test",
  actorKind: "user",
  actorLabel: "ada@example.test",
  action: "update",
  entity: "companies",
  recordId: 7,
  cause: null,
  undoable: true,
  ...over,
});

const memoryApi = (seed: AuditItem[]) => {
  const calls: string[] = [];
  const api: AuditApi = {
    list: async (actor) => ({
      items: seed.filter((i) => actor === "all" || i.actorKind === actor),
      nextBefore: null,
    }),
    undo: async (id) => void calls.push(`undo ${id}`),
  };
  return { api, calls };
};

const renderPage = (api: AuditApi) =>
  render(
    <CoreAdminContext i18nProvider={i18nProvider}>
      <ActivityPage api={api} />
      <Toaster />
    </CoreAdminContext>,
  );

describe("Activité screen", () => {
  beforeEach(async () => {
    await i18nProvider.changeLocale("fr");
  });
  afterEach(async () => {
    await i18nProvider.changeLocale("en");
  });

  it("shows each change with its actor and filters by actor kind", async () => {
    const { api } = memoryApi([
      entry({}),
      entry({
        id: 2,
        actor: "oauth:c1:ada@example.test",
        actorKind: "client",
        actorLabel: "Claude",
        entity: "tags",
      }),
    ]);
    const screen = await renderPage(api);

    await expect
      .element(screen.getByText(/Par ada@example.test/))
      .toBeVisible();
    await expect
      .element(screen.getByText(/Par l'application Claude/))
      .toBeVisible();

    await page.getByRole("radio", { name: "Applications" }).click();
    await expect
      .element(screen.getByText(/Par ada@example.test/))
      .not.toBeInTheDocument();
    await expect
      .element(screen.getByText(/Par l'application Claude/))
      .toBeVisible();
  });

  it("undoes a change from its entry", async () => {
    const { api, calls } = memoryApi([entry({ id: 5 })]);
    const screen = await renderPage(api);

    await page
      .getByRole("button", { name: "Annuler cette modification" })
      .click();

    await expect
      .element(screen.getByText("Modification annulée."))
      .toBeVisible();
    expect(calls).toEqual(["undo 5"]);
  });
});
