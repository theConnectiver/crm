import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { I18nContextProvider } from "ra-core";
import polyglotI18nProvider from "ra-i18n-polyglot";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";

import messages from "../../providers/commons/messages/hub-conversations.fr";
import { ConversationList } from "./ConversationList";
import type { ConversationRow } from "./conversationsApi";

const i18n = polyglotI18nProvider(
  () => ({ ra: {} as never, crm: { hub: messages.crm.hub } }),
  "fr",
);

const row = (n: number, name: string, over: Partial<ConversationRow> = {}) => ({
  key: `c-${n}`,
  contactId: n,
  address: null,
  displayName: name,
  lastAt: 1_000_000 - n,
  lastSubject: `Sujet ${name}`,
  lastDirection: "in" as const,
  unreadCount: 0,
  ambiguous: false,
  pinned: false,
  snoozedUntil: null,
  ...over,
});

/** A server in memory: pin and snooze change what the next list returns. */
function fakeServer() {
  const rows = [row(1, "Alice"), row(2, "Bruno")];
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init?: RequestInit) => {
      const url = new URL(input, "http://x");
      const m = /conversations\/([^/]+)\/(snooze|pin)$/.exec(url.pathname);
      const ok = (body: unknown) =>
        new Response(JSON.stringify(body), { status: 200 });
      if (m) {
        const target = rows.find((r) => r.key === m[1])!;
        calls.push(`${init?.method} ${m[2]}`);
        if (m[2] === "pin") target.pinned = init?.method === "PUT";
        else target.snoozedUntil = init?.method === "PUT" ? 9e15 : null;
        return ok({});
      }
      const snoozed = url.searchParams.get("snoozed") === "true";
      const items = rows
        .filter((r) => (r.snoozedUntil !== null) === snoozed)
        .sort((a, b) => Number(b.pinned) - Number(a.pinned));
      return ok({ items, nextCursor: null });
    }),
  );
  return calls;
}

const renderList = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <I18nContextProvider value={i18n}>
        <MemoryRouter>
          <ConversationList />
        </MemoryRouter>
      </I18nContextProvider>
    </QueryClientProvider>,
  );

afterEach(() => vi.unstubAllGlobals());

describe("conversation list", () => {
  it("moves a pinned conversation to the top", async () => {
    fakeServer();
    await renderList();

    await page
      .getByRole("button", { name: "Épingler la conversation avec Bruno" })
      .click();

    await expect
      .poll(() =>
        Array.from(document.querySelectorAll("li")).map(
          (li) => li.querySelector("span")?.textContent,
        ),
      )
      .toEqual(["Bruno", "Alice"]);
  });

  it("moves a snoozed conversation to the snoozed view and wakes it back", async () => {
    const calls = fakeServer();
    await renderList();

    await page
      .getByRole("button", {
        name: "Mettre en attente la conversation avec Alice",
      })
      .click();
    await page.getByRole("button", { name: "Demain matin" }).click();
    await expect.element(page.getByText("Alice")).not.toBeInTheDocument();
    await page.getByRole("button", { name: "En attente" }).click();
    await page
      .getByRole("button", {
        name: "Remettre la conversation avec Alice dans la liste",
      })
      .click();

    await expect
      .element(page.getByText("Aucune conversation en attente."))
      .toBeVisible();
    expect(calls).toEqual(["PUT snooze", "DELETE snooze"]);
  });
});
