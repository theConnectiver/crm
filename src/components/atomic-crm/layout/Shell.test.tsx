import { memoryStore, I18nContextProvider } from "ra-core";
import { useMemo, type ReactNode } from "react";
import { MemoryRouter, useLocation } from "react-router";
import { render } from "vitest-browser-react";
import { page, userEvent } from "vitest/browser";

import { createCrmDb, createTestAuthProvider } from "@/test/StoryWrapper";
import { CRM } from "../root/CRM";
import { createDataProvider } from "../providers/fakerest";
import type { Db } from "../providers/fakerest/dataGenerator/types";
import { NAV_ITEMS } from "./navModel";
import { primaryActionFor } from "./primaryAction";
import { paletteDestinations } from "./paletteDestinations";
import englishShell from "../providers/commons/messages/shell.en";
import englishServer from "../providers/commons/messages/server.en";
import englishMisc from "../providers/commons/messages/misc.en";
import polyglotI18nProvider from "ra-i18n-polyglot";
import englishMessages from "ra-language-english";
import { mergeTranslations } from "ra-core";
import { englishCrmMessages } from "../providers/commons/englishCrmMessages";

const users = [
  { id: 1, email: "root@example.test", role: "super-admin" },
  { id: 2, email: "bob@example.test", role: "user" },
];

const i18nProvider = polyglotI18nProvider(
  () =>
    mergeTranslations(
      englishMessages,
      englishCrmMessages,
      englishShell,
      englishServer,
      englishMisc,
    ),
  "en",
  [{ locale: "en", name: "English" }],
  { allowMissing: true },
);

const signedInAs = (email: string) => ({
  ...createTestAuthProvider(),
  getIdentity: async () => ({ id: email, fullName: email }),
});

const LocationProbe = () => (
  <output data-testid="location" data-path={useLocation().pathname} />
);

/** The whole application (real shell, real routes) on an in-memory backend. */
const App = ({ email, path }: { email: string; path: string }) => {
  const dataProvider = useMemo(
    () =>
      createDataProvider({
        db: createCrmDb({ users } as unknown as Partial<Db>),
        silent: true,
      }),
    [],
  );
  const store = useMemo(() => memoryStore(), []);
  const authProvider = useMemo(() => signedInAs(email), [email]);
  return (
    <MemoryRouter initialEntries={[path]}>
      <LocationProbe />
      <CRM
        authProvider={authProvider}
        dataProvider={dataProvider}
        i18nProvider={i18nProvider}
        store={store}
      />
    </MemoryRouter>
  );
};

const Wrapped = ({ children }: { children: ReactNode }) => (
  <I18nContextProvider value={i18nProvider}>{children}</I18nContextProvider>
);

// The routes of docs/design/ui-spec.md, plus the CRM ones kept by UL0-2.
const SPEC_ROUTES = [
  "/mail",
  "/calendar",
  "/address-book",
  "/devices",
  "/administration",
  "/system",
  "/ai-access",
  "/settings",
  "/companies",
  "/deals",
  "/tasks",
  "/tags",
  "/contacts",
];

describe("shell navigation model", () => {
  it("lists the four groups of the spec, with the CRM tags as Etiquettes", () => {
    expect([...new Set(NAV_ITEMS.map((entry) => entry.group))]).toEqual([
      "messaging",
      "crm",
      "server",
      "tools",
    ]);
    expect(NAV_ITEMS.map((entry) => entry.to)).toContain("/tags");
    expect(NAV_ITEMS.map((entry) => entry.to)).not.toContain("/sales");
  });

  it("offers the primary button only on list screens that can create", () => {
    expect(primaryActionFor("/mail")).toMatchObject({
      labelKey: "crm.shell.new_message",
    });
    expect(primaryActionFor("/companies/")).toMatchObject({ kind: "link" });
    expect(primaryActionFor("/companies/12/show")).toBeNull();
    expect(primaryActionFor("/settings")).toBeNull();
  });

  it("filters the palette destinations without accent or case", () => {
    const labels: Record<string, string> = {
      "crm.shell.items.tasks": "Tâches",
    };
    const result = paletteDestinations(
      "tache",
      false,
      (key) => labels[key] ?? "",
    );
    expect(result.map((entry) => entry.id)).toEqual(["tasks"]);
  });
});

describe("Sidebar", () => {
  const Screen = ({ email }: { email: string }) => (
    <Wrapped>
      <App email={email} path="/settings" />
    </Wrapped>
  );

  it("shows the four groups, with Server and AI access, to the super-admin", async () => {
    const screen = await render(<Screen email="root@example.test" />);
    for (const name of [
      "Messaging",
      "CRM",
      "Server",
      "Tools",
      "Domains and accounts",
      "Antispam and system",
      "AI access",
      "Tags",
    ]) {
      await expect
        .element(screen.getByText(name, { exact: true }).first())
        .toBeVisible();
    }
  });

  it("hides the Server group and AI access from a user", async () => {
    const screen = await render(<Screen email="bob@example.test" />);
    await expect
      .element(screen.getByRole("link", { name: "Tasks" }))
      .toBeVisible();
    for (const name of [
      "Domains and accounts",
      "Antispam and system",
      "AI access",
    ]) {
      await expect
        .element(screen.getByRole("link", { name }))
        .not.toBeInTheDocument();
    }
    await expect
      .element(screen.getByText("Server", { exact: true }))
      .not.toBeInTheDocument();
  });

  it("marks the open screen as the current page", async () => {
    const screen = await render(<Screen email="root@example.test" />);
    await expect
      .element(screen.getByRole("link", { name: "Settings" }))
      .toHaveAttribute("aria-current", "page");
  });
});

describe.each([
  { label: "1440 px", width: 1440, height: 900 },
  { label: "390 px", width: 390, height: 844 },
])("routes at $label", ({ width, height }) => {
  beforeEach(async () => {
    await page.viewport(width, height);
  });

  for (const path of SPEC_ROUTES) {
    it(`opens ${path} without the not-found page`, async () => {
      const screen = await render(
        <App email="root@example.test" path={path} />,
      );
      await expect
        .element(screen.getByRole("link", { name: "Tags" }))
        .toBeVisible();
      await expect
        .element(screen.getByText("Page not found", { exact: true }))
        .not.toBeInTheDocument();
    });
  }

  it("no longer has the /sales route", async () => {
    const screen = await render(
      <App email="root@example.test" path="/sales" />,
    );
    await expect
      .element(screen.getByText("Page not found", { exact: true }))
      .toBeVisible();
  });

  it("opens the tags screen from its entry", async () => {
    const screen = await render(
      <App email="root@example.test" path="/settings" />,
    );
    await screen.getByRole("link", { name: "Tags" }).click();
    await expect
      .element(screen.getByRole("heading", { name: "Tags" }))
      .toBeVisible();
  });
});

describe("server screens guard", () => {
  beforeEach(async () => {
    await page.viewport(1440, 900);
  });

  for (const { path, title } of [
    { path: "/system", title: "Antispam and system" },
    { path: "/ai-access", title: "AI access" },
    { path: "/administration", title: "Server" },
  ]) {
    it(`shows the access screen at ${path} to a plain user, without redirecting`, async () => {
      const screen = await render(<App email="bob@example.test" path={path} />);
      await expect
        .element(screen.getByText("Access reserved for the administrator"))
        .toBeVisible();
      await expect
        .element(screen.getByTestId("location"))
        .toHaveAttribute("data-path", path);
      await expect
        .element(screen.getByRole("heading", { name: title, exact: true }))
        .not.toBeInTheDocument();
    });

    it(`shows ${path} to the super-admin`, async () => {
      const screen = await render(
        <App email="root@example.test" path={path} />,
      );
      await expect
        .element(screen.getByRole("heading", { name: title, exact: true }))
        .toBeVisible();
    });
  }
});

describe("search on a phone", () => {
  it("has a single search entry, in the top bar, on a page with its own header", async () => {
    await page.viewport(390, 844);
    const screen = await render(
      <App email="root@example.test" path="/contacts" />,
    );
    await expect
      .element(screen.getByRole("button", { name: "Search", exact: true }))
      .toBeVisible();
  });
});

describe("shell touch targets on a phone", () => {
  for (const [width, height] of [
    [390, 844],
    [360, 780],
  ]) {
    it(`gives the brand link, the account menu and the palette field 44 px at ${width} px`, async () => {
      await page.viewport(width, height);
      const screen = await render(
        <App email="root@example.test" path="/settings" />,
      );

      const brand = screen.getByRole("link", { name: /COSMO CRM/ }).element();
      const account = screen
        .getByRole("button", { name: "Account menu" })
        .element();
      for (const target of [brand, account]) {
        const box = target.getBoundingClientRect();
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.height).toBeGreaterThanOrEqual(44);
      }

      await screen.getByRole("button", { name: "Search", exact: true }).click();
      const field = document.querySelector<HTMLElement>("[cmdk-input]")!;
      expect(field.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
      await expect
        .element(screen.getByRole("button", { name: "Close search" }))
        .toBeVisible();
      // the placeholder fits its field, it is not cut off
      const probe = document.createElement("span");
      probe.style.cssText = `position:absolute;visibility:hidden;white-space:nowrap;font:${getComputedStyle(field).font}`;
      probe.textContent = field.getAttribute("placeholder");
      document.body.append(probe);
      const textWidth = probe.getBoundingClientRect().width;
      probe.remove();
      expect(textWidth).toBeLessThanOrEqual(field.clientWidth - 12);
    });
  }
});

describe("command palette", () => {
  it("opens from the search button and navigates to a screen", async () => {
    await page.viewport(1440, 900);
    const screen = await render(
      <App email="root@example.test" path="/settings" />,
    );
    await expect
      .element(screen.getByRole("link", { name: "Tags" }))
      .toBeVisible();
    await screen.getByRole("button", { name: "Search", exact: true }).click();
    await expect.element(screen.getByText("Go to")).toBeVisible();
    await userEvent.keyboard("tags");
    await screen.getByRole("option", { name: "Tags" }).click();
    await expect
      .element(screen.getByRole("heading", { name: "Tags" }))
      .toBeVisible();
  });
});

describe("top bar", () => {
  it("shows the New contact button on the CRM contacts list only", async () => {
    await page.viewport(1440, 900);
    const screen = await render(
      <App email="root@example.test" path="/contacts" />,
    );
    await expect
      .element(screen.getByRole("link", { name: "New contact" }))
      .toBeVisible();
  });

  it("shows no primary button on Settings", async () => {
    await page.viewport(1440, 900);
    const screen = await render(
      <App email="root@example.test" path="/settings" />,
    );
    await expect
      .element(screen.getByRole("link", { name: "Tags" }))
      .toBeVisible();
    await expect
      .element(screen.getByRole("link", { name: /^New / }))
      .not.toBeInTheDocument();
  });
});

describe("skip link, document title and breakpoint", () => {
  it("moves the focus to the page without touching the route", async () => {
    await page.viewport(1440, 900);
    const screen = await render(
      <App email="root@example.test" path="/settings" />,
    );
    await expect
      .element(screen.getByRole("link", { name: "Tags" }))
      .toBeVisible();
    (
      screen
        .getByRole("link", { name: "Skip to content" })
        .element() as HTMLElement
    ).click();
    expect(document.activeElement).toBe(
      document.getElementById("main-content"),
    );
    await expect
      .element(screen.getByTestId("location"))
      .toHaveAttribute("data-path", "/settings");
    expect(window.location.hash).not.toBe("#main-content");
  });

  it("names the document after the open screen, followed by the product", async () => {
    await page.viewport(1440, 900);
    const screen = await render(
      <App email="root@example.test" path="/tasks" />,
    );
    await expect.poll(() => document.title).toBe("Tasks · COSMO CRM");
    await screen.getByRole("link", { name: "Tags" }).click();
    await expect.poll(() => document.title).toBe("Tags · COSMO CRM");
  });

  it("names the home page", async () => {
    await page.viewport(1440, 900);
    await render(<App email="root@example.test" path="/" />);
    await expect.poll(() => document.title).toBe("Home · COSMO CRM");
  });

  it.each([
    { width: 767, position: "static" },
    { width: 768, position: "sticky" },
  ])(
    "switches the sidebar at 768 px (sticky column from 768): $width px",
    async ({ width, position }) => {
      await page.viewport(width, 900);
      const screen = await render(
        <App email="root@example.test" path="/settings" />,
      );
      await expect
        .element(screen.getByRole("link", { name: "Tags" }))
        .toBeVisible();
      const sidebar = document.querySelector("aside")!;
      expect(getComputedStyle(sidebar).position).toBe(position);
    },
  );
});
