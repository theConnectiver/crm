import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { CoreAdminContext } from "ra-core";

import { Toaster } from "@/components/ui/sonner";

import { i18nProvider } from "../providers/commons/i18nProvider";
import { ApprovalsPage } from "./ApprovalsPage";
import { usePendingCount } from "./usePendingCount";
import type { ApprovalsApi, PendingAction } from "./approvalsApi";

const action = (over: Partial<PendingAction>): PendingAction => ({
  id: 1,
  createdAt: "2026-12-01T09:30:00Z",
  requester: "oauth:3",
  method: "DELETE",
  url: "/api/contacts/12",
  body: null,
  summary: "Supprimer le contact Camille Martin",
  preview: { records: [{ record: { first_name: "Camille" } }] },
  status: "pending",
  decidedBy: null,
  decidedAt: null,
  resultStatus: null,
  expiresAt: "2026-12-08T09:30:00Z",
  risk: "high",
  ...over,
});

// An in-memory stand-in for the server: approving runs the action, rejecting does not.
const memoryApi = (seed: PendingAction[]) => {
  let items = seed;
  const calls: string[] = [];
  const decide = (id: number, status: PendingAction["status"]) => {
    items = items.map((a) =>
      a.id === id
        ? { ...a, status, resultStatus: status === "executed" ? 204 : null }
        : a,
    );
    return items.find((a) => a.id === id)!;
  };
  const api: ApprovalsApi = {
    list: async (status) =>
      status ? items.filter((a) => a.status === status) : items,
    approve: async (id) => (
      calls.push(`approve ${id}`),
      decide(id, "executed")
    ),
    reject: async (id) => (calls.push(`reject ${id}`), decide(id, "rejected")),
  };
  return { api, calls };
};

const Badge = ({ api }: { api: ApprovalsApi }) => (
  <span data-testid="badge">{usePendingCount(true, api)}</span>
);

const renderPage = (api: ApprovalsApi) =>
  render(
    <CoreAdminContext i18nProvider={i18nProvider}>
      <Badge api={api} />
      <ApprovalsPage api={api} />
      <Toaster />
    </CoreAdminContext>,
  );

describe("À valider screen", () => {
  beforeEach(async () => {
    await i18nProvider.changeLocale("fr");
  });
  afterEach(async () => {
    await i18nProvider.changeLocale("en");
  });

  it("lists pending actions with their summary and requester, and hides the detail until asked", async () => {
    const screen = await renderPage(memoryApi([action({})]).api);

    await expect
      .element(screen.getByText("Supprimer le contact Camille Martin"))
      .toBeVisible();
    await expect
      .element(screen.getByText(/Demandé par une application IA \(n° 3\)/))
      .toBeVisible();
    expect(document.body.textContent).not.toContain("DELETE /api/contacts/12");

    await page.getByRole("button", { name: "Voir le détail" }).click();

    await expect
      .element(screen.getByTestId("approval-preview"))
      .toHaveTextContent(
        'DELETE /api/contacts/12 { "records": [ { "record": { "first_name": "Camille" } } ] }',
      );
  });

  it("approves an action and moves it to the validated history", async () => {
    const { api, calls } = memoryApi([action({})]);
    const screen = await renderPage(api);

    await page.getByRole("button", { name: "Valider" }).click();

    await expect.element(screen.getByText("Action exécutée.")).toBeVisible();
    await expect.element(screen.getByText("Rien à valider.")).toBeVisible();
    expect(calls).toEqual(["approve 1"]);

    await page.getByRole("radio", { name: "Validées" }).click();
    await expect
      .element(screen.getByText("Supprimer le contact Camille Martin"))
      .toBeVisible();
  });

  it("shows as many pending rows as the badge counts, even behind 200 newer decided rows", async () => {
    const decided = Array.from({ length: 200 }, (_, i) =>
      action({ id: 100 + i, status: "executed", summary: `Done ${i}` }),
    );
    const api = memoryApi([...decided, action({ id: 1 })]).api;
    // The server caps a list at 200 rows, newest first.
    const list = api.list;
    api.list = async (status) => (await list(status)).slice(0, 200);
    const screen = await renderPage(api);

    await expect.element(screen.getByTestId("badge")).toHaveTextContent("1");
    await expect
      .element(screen.getByText("Supprimer le contact Camille Martin"))
      .toBeVisible();
  });

  it("rejects an action without running it", async () => {
    const { api, calls } = memoryApi([action({})]);
    const screen = await renderPage(api);

    await page.getByRole("button", { name: "Refuser" }).click();

    await expect.element(screen.getByText("Action refusée.")).toBeVisible();
    expect(calls).toEqual(["reject 1"]);

    await page.getByRole("radio", { name: "Refusées" }).click();
    await expect
      .element(screen.getByText("Supprimer le contact Camille Martin"))
      .toBeVisible();
  });

  it("shows an empty state when nothing is waiting", async () => {
    const screen = await renderPage(memoryApi([]).api);

    await expect.element(screen.getByText("Rien à valider.")).toBeVisible();
  });

  it("groups pending actions by risk, high first", async () => {
    const { api } = memoryApi([
      action({
        id: 1,
        risk: "medium",
        summary: "Annuler la modification n° 4",
      }),
      action({ id: 2, risk: "high" }),
    ]);
    const screen = await renderPage(api);
    const high = screen.getByTestId("approval-group-high");
    const medium = screen.getByTestId("approval-group-medium");
    await expect
      .element(high.getByText("Supprimer le contact Camille Martin"))
      .toBeVisible();
    await expect
      .element(medium.getByText("Annuler la modification n° 4"))
      .toBeVisible();
    expect(
      high.element().compareDocumentPosition(medium.element()) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });
});
