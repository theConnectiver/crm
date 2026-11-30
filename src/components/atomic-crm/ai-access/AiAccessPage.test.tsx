import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { I18nContextProvider } from "ra-core";

import { testI18nProvider } from "../providers/commons/i18nProvider";
import { AiAccessScreen } from "./AiAccessPage";
import type { AiAccessApi, ApiKey, LogEntry } from "./aiAccessApi";

// An in-memory stand-in for the server: the screen is tested through what it shows.
const memoryApi = (apiUrl: string | null = "https://crm.example.test/api") => {
  let keys: ApiKey[] = [];
  let log: LogEntry[] = [];
  let n = 0;
  const created: { name: string; domains?: string[] }[] = [];
  const api: AiAccessApi = {
    info: async () => ({
      apiUrl,
      domains: ["contacts", "companies", "search", "activity", "attachments"],
    }),
    keys: async () => keys,
    create: async (json) => {
      n += 1;
      created.push(json);
      const key: ApiKey = {
        id: n,
        name: json.name,
        scope: json.scope,
        domains: json.domains ?? null,
        created_at: "2026-11-30T10:00:00Z",
        last_used_at: null,
        revoked_at: null,
      };
      keys = [...keys, key];
      log = [
        {
          id: n,
          at: "2026-11-30T10:00:00Z",
          actor: "admin",
          keyId: n,
          action: "create",
          entity: "api_tokens",
          recordId: n,
        },
        ...log,
      ];
      return { ...key, token: `crm_secret-${n}-abc` };
    },
    revoke: async (id) => {
      keys = keys.map((k) =>
        k.id === id ? { ...k, revoked_at: "2026-11-30T11:00:00Z" } : k,
      );
    },
    log: async (keyId) =>
      keyId === undefined ? log : log.filter((l) => l.keyId === keyId),
  };
  return { api, created };
};

const renderScreen = (api: AiAccessApi) =>
  render(
    <I18nContextProvider value={testI18nProvider}>
      <AiAccessScreen api={api} />
    </I18nContextProvider>,
  );

describe("AI access screen", () => {
  it("shows the API address and says there is no key when none exists", async () => {
    const screen = await renderScreen(memoryApi().api);

    await expect
      .element(screen.getByText("https://crm.example.test/api"))
      .toBeVisible();
    await expect.element(screen.getByText("No key.")).toBeVisible();
    expect(document.body.textContent).not.toContain("undefined");
  });

  it("says the address is not configured instead of showing a broken one", async () => {
    const screen = await renderScreen(memoryApi(null).api);

    await expect
      .element(screen.getByText("The API address is not configured."))
      .toBeVisible();
  });

  it("shows the secret once after creation, then revoking removes the key", async () => {
    const screen = await renderScreen(memoryApi().api);

    await page.getByLabelText("Name").fill("Sluice");
    await page.getByRole("button", { name: "Create the key" }).click();

    await expect.element(screen.getByText("crm_secret-1-abc")).toBeVisible();
    await expect.element(screen.getByText("Key created: Sluice")).toBeVisible();
    await expect
      .element(screen.getByText("It will not be shown again. Copy it now."))
      .toBeVisible();

    await page.getByRole("button", { name: "Revoke Sluice" }).click();
    await expect.element(screen.getByText("No key.")).toBeVisible();
    await expect
      .element(screen.getByRole("button", { name: "Revoke Sluice" }))
      .not.toBeInTheDocument();
    await expect
      .element(screen.getByText("crm_secret-1-abc"))
      .not.toBeInTheDocument();
  });

  it("limits a key to the chosen domains and never offers search, activity or attachments", async () => {
    const { api, created } = memoryApi();
    const screen = await renderScreen(api);

    await page.getByLabelText("Name").fill("Limited");
    await page.getByLabelText("Some domains only").click();
    await expect.element(screen.getByLabelText("contacts")).toBeVisible();
    await expect
      .element(screen.getByLabelText("search"))
      .not.toBeInTheDocument();
    await expect
      .element(screen.getByLabelText("attachments"))
      .not.toBeInTheDocument();
    await page.getByLabelText("contacts").click();
    await page.getByRole("button", { name: "Create the key" }).click();

    await expect
      .element(screen.getByText("Key created: Limited"))
      .toBeVisible();
    expect(created).toEqual([
      { name: "Limited", scope: "read", domains: ["contacts"] },
    ]);
  });

  it("lists the actions of a key in the log tab", async () => {
    const screen = await renderScreen(memoryApi().api);
    await page.getByLabelText("Name").fill("Sluice");
    await page.getByRole("button", { name: "Create the key" }).click();
    await expect.element(screen.getByText("Key created: Sluice")).toBeVisible();

    await page.getByRole("tab", { name: "Log" }).click();

    await expect.element(screen.getByText("Creation")).toBeVisible();
    await expect.element(screen.getByText("api_tokens #1")).toBeVisible();
  });

  it("carries the focus outline on the name field container, not on the input", async () => {
    const screen = await renderScreen(memoryApi().api);

    await page.getByLabelText("Name").click();

    const field = screen.getByTestId("key-name-field").element();
    const input = field.querySelector("input")!;
    expect(getComputedStyle(field).outlineStyle).not.toBe("none");
    expect(getComputedStyle(field).outlineWidth).toBe("2px");
    expect(getComputedStyle(input).outlineWidth).toBe("0px");
  });
});
