import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { CoreAdminContext } from "ra-core";
import { Toaster } from "@/components/ui/sonner";

import { i18nProvider } from "../providers/commons/i18nProvider";
import { AiAccessScreen } from "./AiAccessPage";
import type { AiAccessApi, ApiKey, LogEntry, OAuthGrant } from "./aiAccessApi";

// An in-memory stand-in for the server: the screen is tested through what it shows.
const memoryApi = (apiUrl: string | null = "https://crm.example.test") => {
  let grants: OAuthGrant[] = [];
  const revoked: number[] = [];
  let keys: ApiKey[] = [];
  let log: LogEntry[] = [];
  let n = 0;
  const created: { name: string; scope: string; domains?: string[] }[] = [];
  const api: AiAccessApi = {
    info: async () => ({
      apiUrl,
      mcpUrl: apiUrl && `${apiUrl}/mcp`,
      oauthMetadataUrl: null,
      domains: ["contacts", "companies", "search", "activity", "attachments"],
    }),
    keys: async () => keys,
    grants: async () => grants,
    revokeGrant: async (id) => {
      revoked.push(id);
      grants = grants.filter((g) => g.id !== id);
    },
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
          client: null,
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
  return {
    api,
    created,
    revoked,
    seed: (list: ApiKey[]) => (keys = list),
    seedGrants: (list: OAuthGrant[]) => (grants = list),
  };
};

const serverError = () => Object.assign(new Error("boom"), { status: 500 });

const renderBare = (api: AiAccessApi) =>
  render(
    <CoreAdminContext i18nProvider={i18nProvider}>
      <AiAccessScreen api={api} />
      <Toaster />
    </CoreAdminContext>,
  );

// Most tests are about the legacy keys: open that tab.
const renderScreen = async (api: AiAccessApi) => {
  const screen = await renderBare(api);
  await page.getByRole("tab", { name: "Clés API (ancien mode)" }).click();
  return screen;
};

const createKey = async (name: string) => {
  await page.getByRole("button", { name: "Nouvelle clé" }).click();
  await page.getByLabelText("Nom").fill(name);
  await page.getByRole("button", { name: "Créer la clé" }).click();
};

describe("AI access screen", () => {
  beforeEach(async () => {
    await i18nProvider.changeLocale("fr");
  });
  afterEach(async () => {
    await i18nProvider.changeLocale("en");
    vi.restoreAllMocks();
  });

  it("shows an empty state when no key exists", async () => {
    const screen = await renderScreen(memoryApi().api);

    await expect.element(screen.getByText("Aucune clé.")).toBeVisible();
    expect(document.body.textContent).not.toContain("undefined");
  });

  it("shows the MCP and API addresses of the configured public URL, each with a copy button", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.spyOn(navigator.clipboard, "writeText").mockImplementation(writeText);
    const screen = await renderBare(memoryApi().api);

    await expect
      .element(screen.getByText("https://crm.example.test/mcp"))
      .toBeVisible();
    await expect
      .element(screen.getByText("https://crm.example.test/api"))
      .toBeVisible();
    await expect
      .element(screen.getByText("https://crm.example.test/openapi.json"))
      .toBeVisible();
    await expect
      .element(screen.getByText(/se connecte avec OAuth/))
      .toBeVisible();

    await page.getByRole("button", { name: "Copier : Adresse MCP" }).click();

    await expect
      .element(page.getByRole("button", { name: "Copié : Adresse MCP" }))
      .toBeVisible();
    expect(writeText).toHaveBeenCalledWith("https://crm.example.test/mcp");
  });

  it("says the address is not configured instead of showing a broken one", async () => {
    const screen = await renderBare(memoryApi(null).api);

    await expect
      .element(screen.getByText("L'adresse de l'API n'est pas configurée."))
      .toBeVisible();
    expect(document.body.textContent).not.toContain("null/mcp");
  });

  it("lists the connected applications with French rights and revokes one with an undo window", async () => {
    const { api, seedGrants, revoked } = memoryApi();
    seedGrants([
      {
        id: 7,
        clientId: "c1",
        clientName: "Assistant IA",
        userEmail: "camille.martin@exemple.fr",
        scopes: ["contacts:read", "delete"],
        createdAt: "2026-11-30T10:00:00Z",
        lastUsedAt: null,
      },
    ]);
    const screen = await renderBare(api);

    await expect.element(screen.getByText("Assistant IA")).toBeVisible();
    await expect
      .element(screen.getByText("camille.martin@exemple.fr"))
      .toBeVisible();
    await expect
      .element(
        screen.getByText(
          "Consulter les contacts · Supprimer ou fusionner des éléments",
        ),
      )
      .toBeVisible();

    await page.getByRole("button", { name: "Révoquer Assistant IA" }).click();

    await expect
      .element(screen.getByText("Accès de Assistant IA révoqué"))
      .toBeVisible();
    await expect
      .element(screen.getByText("Aucune application connectée."))
      .toBeVisible();
    expect(revoked).toEqual([]);
  });

  it("does not revoke when the user presses Annuler", async () => {
    const { api, seedGrants, revoked } = memoryApi();
    seedGrants([
      {
        id: 8,
        clientId: "c1",
        clientName: "Assistant IA",
        userEmail: "camille.martin@exemple.fr",
        scopes: ["contacts:read"],
        createdAt: "2026-11-30T10:00:00Z",
        lastUsedAt: "2026-12-01T10:00:00Z",
      },
    ]);
    await renderBare(api);

    await page.getByRole("button", { name: "Révoquer Assistant IA" }).click();
    await page.getByRole("button", { name: "Annuler" }).click();

    await expect
      .element(page.getByText("Assistant IA", { exact: true }))
      .toBeVisible();
    expect(revoked).toEqual([]);
  });

  it("creates a key in a sheet and shows the secret once, until the sheet closes", async () => {
    const screen = await renderScreen(memoryApi().api);

    await createKey("Sluice");

    await expect.element(screen.getByText("crm_secret-1-abc")).toBeVisible();
    await expect.element(screen.getByText("Clé créée : Sluice")).toBeVisible();
    await expect
      .element(
        screen.getByText("Elle ne sera plus affichée. Copiez-la maintenant."),
      )
      .toBeVisible();

    await page.getByRole("button", { name: "Fermer" }).click();

    await expect
      .element(screen.getByText("crm_secret-1-abc"))
      .not.toBeInTheDocument();
    await expect.element(screen.getByText("Sluice")).toBeVisible();
  });

  it("does not bring the secret back after the screen is mounted again", async () => {
    const { api } = memoryApi();
    const first = await renderScreen(api);
    await createKey("Sluice");
    await expect.element(first.getByText("crm_secret-1-abc")).toBeVisible();

    await first.unmount();
    const second = await renderScreen(api);

    await expect.element(second.getByText("Sluice")).toBeVisible();
    await expect
      .element(second.getByText("crm_secret-1-abc"))
      .not.toBeInTheDocument();
  });

  it("never logs the secret and never stores it in the browser", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map(
      (method) => vi.spyOn(console, method),
    );
    const screen = await renderScreen(memoryApi().api);

    await createKey("Sluice");
    await expect.element(screen.getByText("crm_secret-1-abc")).toBeVisible();
    await page.getByRole("button", { name: "Fermer" }).click();

    const logged = JSON.stringify(spies.flatMap((spy) => spy.mock.calls));
    expect(logged).not.toContain("crm_secret-1-abc");
    const stored = JSON.stringify([
      Object.entries(localStorage),
      Object.entries(sessionStorage),
    ]);
    expect(stored).not.toContain("crm_secret-1-abc");
  });

  it("offers rights and reach as segmented radio groups with a selected state", async () => {
    const { api, created } = memoryApi();
    const screen = await renderScreen(api);

    await page.getByRole("button", { name: "Nouvelle clé" }).click();
    await expect
      .element(screen.getByRole("radiogroup", { name: "Droits" }))
      .toBeVisible();
    await expect
      .element(screen.getByRole("radiogroup", { name: "Domaines" }))
      .toBeVisible();
    expect(
      document.querySelectorAll("input[type=radio][name=scope]"),
    ).toHaveLength(0);
    await page.getByRole("radio", { name: "Lecture et écriture" }).click();
    await expect
      .element(page.getByRole("radio", { name: "Lecture et écriture" }))
      .toBeChecked();
    await page.getByLabelText("Nom").fill("Écriture");
    await page.getByRole("button", { name: "Créer la clé" }).click();

    await expect
      .element(screen.getByText("Clé créée : Écriture"))
      .toBeVisible();
    expect(created).toEqual([{ name: "Écriture", scope: "write" }]);
  });

  it("limits a key to the chosen domains and never offers search, activity or attachments", async () => {
    const { api, created } = memoryApi();
    const screen = await renderScreen(api);

    await page.getByRole("button", { name: "Nouvelle clé" }).click();
    await page.getByLabelText("Nom").fill("Limitée");
    await page.getByRole("radio", { name: "Certains domaines" }).click();
    await expect.element(screen.getByLabelText("contacts")).toBeVisible();
    await expect
      .element(screen.getByLabelText("search"))
      .not.toBeInTheDocument();
    await expect
      .element(screen.getByLabelText("attachments"))
      .not.toBeInTheDocument();
    await page.getByLabelText("contacts").click();
    await page.getByRole("button", { name: "Créer la clé" }).click();

    await expect.element(screen.getByText("Clé créée : Limitée")).toBeVisible();
    expect(created).toEqual([
      { name: "Limitée", scope: "read", domains: ["contacts"] },
    ]);
  });

  it("shows a dot and a French label on each key's status row, then revoking removes the key", async () => {
    const screen = await renderScreen(memoryApi().api);
    await createKey("Sluice");
    await page.getByRole("button", { name: "Fermer" }).click();

    await expect.element(screen.getByText("Jamais utilisée")).toBeVisible();
    const dot = document.querySelector('[data-slot="status-dot"]');
    expect(dot?.getAttribute("data-state")).toBe("unused");
    expect(dot?.getAttribute("aria-hidden")).toBe("true");

    await page.getByRole("button", { name: "Révoquer Sluice" }).click();
    await expect.element(screen.getByText("Aucune clé.")).toBeVisible();
  });

  it("marks a key that was used with its last usage date", async () => {
    const { api, seed } = memoryApi();
    seed([
      {
        id: 9,
        name: "Ancienne",
        scope: "read",
        domains: null,
        created_at: "2026-11-01T10:00:00Z",
        last_used_at: "2026-11-20T10:00:00Z",
        revoked_at: null,
      },
    ]);
    const screen = await renderScreen(api);

    await expect
      .element(screen.getByText(/Utilisée, dernier usage/))
      .toBeVisible();
    expect(
      document
        .querySelector('[data-slot="status-dot"]')
        ?.getAttribute("data-state"),
    ).toBe("used");
  });

  it("lists the actions of a key in the log tab and filters them with a segmented control", async () => {
    const screen = await renderScreen(memoryApi().api);
    await createKey("Sluice");
    await page.getByRole("button", { name: "Fermer" }).click();

    await page.getByRole("tab", { name: "Journal" }).click();

    await expect.element(screen.getByText("Création")).toBeVisible();
    await expect.element(screen.getByText("api_tokens #1")).toBeVisible();
    await page.getByRole("radio", { name: "Sluice" }).click();
    await expect
      .element(page.getByRole("radio", { name: "Sluice" }))
      .toBeChecked();
  });

  it("shows an empty state in the log when there is no action", async () => {
    const screen = await renderScreen(memoryApi().api);

    await page.getByRole("tab", { name: "Journal" }).click();

    await expect.element(screen.getByText("Aucune action.")).toBeVisible();
  });

  it("shows the error state when the keys fail to load and retries on demand", async () => {
    const { api } = memoryApi();
    let calls = 0;
    const flaky: AiAccessApi = {
      ...api,
      keys: async () => {
        calls += 1;
        if (calls === 1) throw serverError();
        return api.keys();
      },
    };
    const screen = await renderScreen(flaky);

    await expect
      .element(screen.getByText("Impossible de charger les données"))
      .toBeVisible();
    await page.getByRole("button", { name: "Réessayer" }).click();

    await expect.element(screen.getByText("Aucune clé.")).toBeVisible();
    expect(document.body.textContent).not.toContain("boom");
  });

  it("shows the error state when the log fails to load and retries on demand", async () => {
    const { api } = memoryApi();
    let calls = 0;
    const flaky: AiAccessApi = {
      ...api,
      log: async (keyId) => {
        calls += 1;
        if (calls === 1) throw serverError();
        return api.log(keyId);
      },
    };
    const screen = await renderScreen(flaky);
    await page.getByRole("tab", { name: "Journal" }).click();

    await expect
      .element(screen.getByText("Impossible de charger les données"))
      .toBeVisible();
    await page.getByRole("button", { name: "Réessayer" }).click();

    await expect.element(screen.getByText("Aucune action.")).toBeVisible();
  });

  it("carries the focus outline on the name field container, not on the input", async () => {
    const screen = await renderScreen(memoryApi().api);
    await page.getByRole("button", { name: "Nouvelle clé" }).click();

    await page.getByLabelText("Nom").click();

    const field = screen.getByTestId("key-name-field").element();
    const input = field.querySelector("input")!;
    expect(getComputedStyle(field).outlineStyle).not.toBe("none");
    expect(getComputedStyle(field).outlineWidth).toBe("2px");
    expect(getComputedStyle(input).outlineWidth).toBe("0px");
  });
});
