import { memoryStore, I18nContextProvider } from "ra-core";
import { useMemo, type ReactNode } from "react";
import { MemoryRouter, useLocation } from "react-router";
import { render } from "vitest-browser-react";
import { page, userEvent } from "vitest/browser";

import { createCrmDb, createTestAuthProvider } from "@/test/StoryWrapper";
import { CRM } from "../root/CRM";
import { createDataProvider } from "../providers/fakerest";
import type { Db } from "../providers/fakerest/dataGenerator/types";
import { NAV_ITEMS, visibleNavItems } from "./navModel";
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

/** Marks a session whose rights never finish loading. */
const PENDING = ["__pending__"];

const signedInAs = (email: string, readable?: string[]) => ({
  ...createTestAuthProvider(),
  getPermissions: () =>
    readable === PENDING
      ? new Promise<never>(() => {})
      : Promise.resolve({ readable }),
  getIdentity: async () => ({ id: email, fullName: email }),
});

const LocationProbe = () => (
  <output data-testid="location" data-path={useLocation().pathname} />
);

/** The whole application (real shell, real routes) on an in-memory backend. */
const App = ({
  email,
  path,
  readable,
}: {
  email: string;
  path: string;
  readable?: string[];
}) => {
  const dataProvider = useMemo(
    () =>
      createDataProvider({
        db: createCrmDb({ users } as unknown as Partial<Db>),
        silent: true,
      }),
    [],
  );
  const store = useMemo(() => memoryStore(), []);
  const authProvider = useMemo(
    () => signedInAs(email, readable),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [email],
  );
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
  "/devices",
  "/administration",
  "/system",
  "/approvals",
  "/activity-log",
  "/ai-access",
  "/settings",
  "/companies",
  "/deals",
  "/reports",
  "/tasks",
  "/sequences",
  "/tags",
  "/objects",
  "/contacts",
];

// Every route the sidebar and the Plus sheet offered before the regrouping.
const PREVIOUS_ROUTES = [
  "/mail",
  "/conversations",
  "/calendar",
  "/contacts",
  "/devices",
  "/companies",
  "/deals",
  "/reports",
  "/tasks",
  "/sequences",
  "/tags",
  "/objects",
  "/administration",
  "/system",
  "/approvals",
  "/assistant",
  "/activity-log",
  "/ai-access",
  "/settings",
];

describe("shell navigation model", () => {
  it("lists the everyday groups first and the settings footer last", () => {
    expect([...new Set(NAV_ITEMS.map((entry) => entry.group))]).toEqual([
      "today",
      "exchanges",
      "sales",
      "reporting",
      "settings",
    ]);
    expect(NAV_ITEMS.map((entry) => entry.to)).not.toContain("/sales");
  });

  it("keeps every route reachable before the regrouping in the navigation", () => {
    const destinations = NAV_ITEMS.map((entry) => entry.to);
    for (const route of PREVIOUS_ROUTES) {
      expect(destinations).toContain(route);
    }
  });

  it("folds the server and AI access entries into the settings footer", () => {
    const serverEntries = NAV_ITEMS.filter((entry) => entry.superAdminOnly);
    expect(serverEntries.map((entry) => entry.to)).toEqual([
      "/activity-log",
      "/administration",
      "/system",
      "/ai-access",
    ]);
    for (const entry of serverEntries) {
      expect(entry.group).toBe("settings");
    }
  });

  it("has no two entries pointing at the same route", () => {
    const destinations = NAV_ITEMS.map((entry) => entry.to);
    expect(new Set(destinations).size).toBe(destinations.length);
  });

  it("offers the primary button only on list screens that can create", () => {
    // Courrier carries its own single compose button, in the list header.
    expect(primaryActionFor("/")).toMatchObject({
      kind: "link",
      to: "/contacts/create",
    });
    expect(primaryActionFor("/mail")).toBeNull();
    expect(primaryActionFor("/companies/")).toMatchObject({ kind: "link" });
    expect(primaryActionFor("/companies/12/show")).toBeNull();
    expect(primaryActionFor("/settings")).toBeNull();
  });

  it("drops the entries of unreadable entities from the model and the palette", () => {
    const canRead = (entity: string) => entity === "contacts";
    const to = (list: { to: string }[]) => list.map((entry) => entry.to);
    expect(to(visibleNavItems(false, canRead))).toContain("/contacts");
    expect(to(visibleNavItems(false, canRead))).not.toContain("/deals");
    expect(to(visibleNavItems(false, canRead))).toContain("/mail");
    expect(
      to(paletteDestinations("", false, undefined, canRead)),
    ).not.toContain("/deals");
    expect(to(visibleNavItems(true))).toContain("/deals");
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
  const Screen = ({
    email,
    path = "/settings",
    readable,
  }: {
    email: string;
    path?: string;
    readable?: string[];
  }) => (
    <Wrapped>
      <App email={email} path={path} readable={readable} />
    </Wrapped>
  );

  /** The labels of the links inside a sidebar group, in display order. */
  const linkNamesOf = (group: HTMLElement) =>
    [...group.querySelectorAll("a")].map((link) => link.textContent?.trim());

  /** A sidebar group, once the page has rendered it. */
  const groupNamed = async (
    screen: Awaited<ReturnType<typeof render>>,
    name: string,
  ) => {
    const group = screen.getByRole("group", { name });
    await expect.element(group).toBeVisible();
    return group.element() as HTMLElement;
  };

  it("shows the everyday groups in order, each with its entries", async () => {
    const screen = await render(<Screen email="root@example.test" />);
    const expected = {
      Today: ["Cockpit", "Tasks", "Calendar", "To approve"],
      Exchanges: ["Mail", "Conversations", "Assistant"],
      Sales: ["Contacts", "Companies", "Deals", "Sequences", "Tags"],
      Reporting: ["Reports", "Personal objects"],
    };
    for (const [name, links] of Object.entries(expected)) {
      expect(linkNamesOf(await groupNamed(screen, name))).toEqual(links);
    }
  });

  it("links Contacts to the address book", async () => {
    const screen = await render(<Screen email="root@example.test" />);
    await expect
      .element(
        screen
          .getByRole("group", { name: "Sales" })
          .getByRole("link", { name: "Contacts" }),
      )
      .toHaveAttribute("href", "/contacts");
  });

  it("shows Settings as an expanded footer button on the settings screen", async () => {
    const screen = await render(<Screen email="root@example.test" />);
    const toggle = screen.getByRole("button", { name: "Settings" });
    await expect.element(toggle).toHaveAttribute("aria-expanded", "true");
    await expect
      .element(screen.getByRole("link", { name: "Devices" }))
      .toBeVisible();
  });

  it("collapses the footer on click and hides its entries", async () => {
    const screen = await render(<Screen email="root@example.test" />);
    const toggle = screen.getByRole("button", { name: "Settings" });
    await toggle.click();
    await expect.element(toggle).toHaveAttribute("aria-expanded", "false");
    await expect
      .element(screen.getByRole("link", { name: "Devices" }))
      .not.toBeInTheDocument();
    await toggle.click();
    await expect.element(toggle).toHaveAttribute("aria-expanded", "true");
  });

  it("starts the footer collapsed on a screen outside it", async () => {
    const screen = await render(
      <Screen email="root@example.test" path="/mail" />,
    );
    await expect
      .element(screen.getByRole("button", { name: "Settings" }))
      .toHaveAttribute("aria-expanded", "false");
  });

  it("lists the server entries in the footer to the super-admin", async () => {
    const screen = await render(<Screen email="root@example.test" />);
    // The role loads after the first paint: wait for the server entries.
    await expect
      .element(screen.getByRole("link", { name: "AI access" }))
      .toBeVisible();
    const footer = await groupNamed(screen, "Settings");
    expect(linkNamesOf(footer)).toEqual([
      "Devices",
      "Activity",
      "Domains and accounts",
      "Antispam and system",
      "AI access",
      "Settings",
    ]);
  });

  it("hides the server entries from a user, who keeps Devices and Settings", async () => {
    const screen = await render(<Screen email="bob@example.test" />);
    const footer = await groupNamed(screen, "Settings");
    expect(linkNamesOf(footer)).toEqual(["Devices", "Settings"]);
    for (const name of [
      "Domains and accounts",
      "Antispam and system",
      "AI access",
      "Activity",
    ]) {
      await expect
        .element(screen.getByRole("link", { name }))
        .not.toBeInTheDocument();
    }
  });

  it("hides the entries whose entity the role cannot read", async () => {
    const screen = await render(
      <Screen email="bob@example.test" readable={["contacts", "tasks"]} />,
    );
    await expect
      .element(screen.getByRole("link", { name: "Contacts" }))
      .toBeVisible();
    await expect
      .element(screen.getByRole("link", { name: "Tasks" }))
      .toBeVisible();
    for (const name of ["Deals", "Companies", "Tags", "Reports"]) {
      await expect
        .element(screen.getByRole("link", { name }))
        .not.toBeInTheDocument();
    }
  });

  it("keeps gated entries hidden while the rights are still loading", async () => {
    const screen = await render(
      <Screen email="bob@example.test" readable={PENDING} />,
    );
    await expect
      .element(screen.getByRole("link", { name: "Calendar" }))
      .toBeVisible();
    for (const name of ["Contacts", "Tasks", "Deals", "Tags"]) {
      await expect
        .element(screen.getByRole("link", { name }))
        .not.toBeInTheDocument();
    }
  });

  it("marks the open screen as the current page", async () => {
    const screen = await render(<Screen email="root@example.test" />);
    await expect
      .element(screen.getByRole("link", { name: "Settings" }))
      .toHaveAttribute("aria-current", "page");
  });

  it("marks only the home entry on the home page", async () => {
    const screen = await render(
      <Screen email="root@example.test" path="/mail" />,
    );
    await expect
      .element(screen.getByRole("link", { name: "Cockpit" }))
      .not.toHaveAttribute("aria-current");
    await expect
      .element(screen.getByRole("link", { name: "Mail" }))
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
        .element(
          screen.getByRole("navigation", { name: "Main navigation" }).first(),
        )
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
    if (width < 768) {
      await screen.getByRole("button", { name: "More" }).click();
    }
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

describe("mobile navigation rights", () => {
  it("lists only the readable entities in the More sheet", async () => {
    await page.viewport(390, 844);
    const screen = await render(
      <App email="bob@example.test" path="/" readable={["tasks"]} />,
    );
    await screen.getByRole("button", { name: "More" }).click();
    await expect
      .element(screen.getByRole("link", { name: "Tasks" }))
      .toBeVisible();
    for (const name of ["Companies", "Tags", "Reports"]) {
      await expect
        .element(screen.getByRole("link", { name }))
        .not.toBeInTheDocument();
    }
  });
});

describe("mobile shell", () => {
  const PHONES = [
    [360, 780],
    [390, 844],
    [430, 932],
  ] as const;

  // Every destination of the super-admin: label and route.
  const DESTINATIONS = [
    ["Mail", "/mail"],
    ["Calendar", "/calendar"],
    ["Contacts", "/contacts"],
    ["Devices", "/devices"],
    ["Companies", "/companies"],
    ["Deals", "/deals"],
    ["Reports", "/reports"],
    ["Cockpit", "/"],
    ["Personal objects", "/objects"],
    ["Tasks", "/tasks"],
    ["Sequences", "/sequences"],
    ["Tags", "/tags"],
    ["Domains and accounts", "/administration"],
    ["Antispam and system", "/system"],
    ["To approve", "/approvals"],
    ["Activity", "/activity-log"],
    ["AI access", "/ai-access"],
    ["Settings", "/settings"],
  ] as const;

  for (const [width, height] of PHONES) {
    it(`shows a 56 px tab bar and one 52 px top bar at ${width} px, with 44 px targets`, async () => {
      await page.viewport(width, height);
      const screen = await render(
        <App email="root@example.test" path="/mail" />,
      );
      const bar = screen
        .getByRole("navigation", { name: "Main navigation" })
        .element();
      await expect
        .element(screen.getByRole("link", { name: "Mail" }))
        .toBeVisible();
      const barBox = bar.getBoundingClientRect();
      expect(barBox.height).toBe(56);
      expect(Math.round(barBox.bottom)).toBe(height);
      const tabs = [...bar.querySelectorAll("a, button")];
      expect(tabs.map((tab) => tab.textContent?.trim())).toEqual([
        "Cockpit",
        "Mail",
        "Contacts",
        "Deals",
        "More",
      ]);

      const headers = document.querySelectorAll("header");
      const top = headers[0].getBoundingClientRect();
      expect(top.height).toBe(52);

      const targets = [
        ...tabs,
        screen.getByRole("button", { name: "Search", exact: true }).element(),
        screen.getByRole("button", { name: "Account menu" }).element(),
        screen.getByRole("button", { name: "New message" }).element(),
      ];
      for (const target of targets) {
        const box = target.getBoundingClientRect();
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.height).toBeGreaterThanOrEqual(44);
      }
      // One bar: the sidebar is gone from the page.
      expect(document.querySelector("aside")).toBeNull();
    });

    it(`starts the first content at y <= 112 px at ${width} px`, async () => {
      await page.viewport(width, height);
      await render(<App email="root@example.test" path="/tasks" />);
      const main = document.getElementById("main-content")!;
      await expect.poll(() => main.firstElementChild).not.toBeNull();
      const first = main.firstElementChild!.getBoundingClientRect();
      expect(first.top).toBeLessThanOrEqual(112);
    });
  }

  it.each(DESTINATIONS)(
    "reaches %s in two taps through the Plus sheet",
    async (label, route) => {
      await page.viewport(390, 844);
      const screen = await render(
        <App email="root@example.test" path="/settings" />,
      );
      await screen.getByRole("button", { name: "More" }).click();
      const sheet = screen.getByRole("dialog");
      await screen.getByRole("link", { name: label, exact: true }).click();
      await expect
        .element(screen.getByTestId("location"))
        .toHaveAttribute("data-path", route);
      await expect.element(sheet).not.toBeInTheDocument();
    },
  );

  it("groups the sheet rows at 44 px minimum", async () => {
    await page.viewport(360, 780);
    const screen = await render(<App email="root@example.test" path="/mail" />);
    await screen.getByRole("button", { name: "More" }).click();
    // the account role loads after the first paint
    await expect
      .element(screen.getByRole("link", { name: "AI access", exact: true }))
      .toBeVisible();
    // Measure once the sheet's entry transition is over: a row measured
    // mid-transition can report a fractional height below 44 px.
    const dialog = screen.getByRole("dialog").element();
    await Promise.all(
      dialog.getAnimations({ subtree: true }).map((a) => a.finished),
    );
    await expect
      .poll(() => dialog.hasAttribute("data-starting-style"))
      .toBe(false);
    const rows = [...dialog.querySelectorAll("a")];
    // Exact order and content: the rows' hrefs must equal, in order, the
    // destinations the shell shows this role. A dropped or duplicated entry fails here.
    expect(rows.map((row) => row.getAttribute("href"))).toEqual(
      visibleNavItems(true).map((entry) => entry.to),
    );
    // Poll: under CPU load the sheet can still be settling its layout; the
    // 44 px floor must hold once it does.
    await expect
      .poll(() =>
        Math.min(...rows.map((row) => row.getBoundingClientRect().height)),
      )
      .toBeGreaterThanOrEqual(44);
    for (const group of [
      "Today",
      "Exchanges",
      "Sales",
      "Reporting",
      "Settings",
    ]) {
      await expect
        .element(
          screen.getByRole("dialog").getByText(group, { exact: true }).first(),
        )
        .toBeVisible();
    }
  });

  it.each([
    ["/settings", "Settings"],
    ["/administration", "Domains and accounts"],
  ])(
    "marks the open entry as current after a direct load of %s",
    async (path, label) => {
      await page.viewport(390, 844);
      const screen = await render(
        <App email="root@example.test" path={path} />,
      );
      const more = screen.getByRole("button", { name: "More" });
      await expect.element(more).toHaveAttribute("aria-current", "page");
      await more.click();
      await expect
        .element(screen.getByRole("link", { name: label, exact: true }))
        .toHaveAttribute("aria-current", "page");
    },
  );

  it("marks the tab that holds the open screen, and only that one", async () => {
    await page.viewport(390, 844);
    const screen = await render(
      <App email="root@example.test" path="/deals" />,
    );
    await expect
      .element(screen.getByRole("link", { name: "Deals" }))
      .toHaveAttribute("aria-current", "page");
    await expect
      .element(screen.getByRole("button", { name: "More" }))
      .not.toHaveAttribute("aria-current");
  });

  it("keeps the desktop sidebar and search field, with no tab bar, at 1440 px", async () => {
    await page.viewport(1440, 900);
    const screen = await render(
      <App email="root@example.test" path="/settings" />,
    );
    await expect
      .element(screen.getByRole("link", { name: "Tags" }))
      .toBeVisible();
    await expect
      .element(screen.getByRole("button", { name: "More" }))
      .not.toBeInTheDocument();
    // Réglages has its own "Sections" nav (UI-17), so count the main
    // navigation landmark and the tab bar marker, not every <nav>.
    expect(
      document.querySelectorAll('[aria-label="Main navigation"]'),
    ).toHaveLength(1);
    expect(document.querySelector("[data-tab-id]")).toBeNull();
    await expect
      .element(screen.getByText("Go to… or run a command"))
      .toBeVisible();
  });

  it("opens one search from the top bar icon", async () => {
    await page.viewport(390, 844);
    const screen = await render(
      <App email="root@example.test" path="/settings" />,
    );
    await screen.getByRole("button", { name: "Search", exact: true }).click();
    const field = document.querySelector<HTMLElement>("[cmdk-input]")!;
    expect(field.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    await expect
      .element(screen.getByRole("button", { name: "Close search" }))
      .toBeVisible();
  });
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
    { width: 767, sidebar: false },
    { width: 768, sidebar: true },
  ])(
    "switches the sidebar for the tab bar at 768 px: $width px",
    async ({ width, sidebar }) => {
      await page.viewport(width, 900);
      const screen = await render(
        <App email="root@example.test" path="/settings" />,
      );
      await expect
        .element(
          screen.getByRole("navigation", { name: "Main navigation" }).first(),
        )
        .toBeVisible();
      expect(document.querySelector("aside") !== null).toBe(sidebar);
      expect(document.querySelector("[data-tab-id=more]") !== null).toBe(
        !sidebar,
      );
    },
  );
});

describe("notification bell at desktop width", () => {
  beforeEach(async () => {
    await page.viewport(1440, 900);
  });

  for (const path of ["/", "/contacts", "/notifications", "/no-such-page"]) {
    it(`keeps the main area visible next to the bell at ${path}`, async () => {
      const screen = await render(
        <App email="root@example.test" path={path} />,
      );
      await expect.element(screen.getByRole("main")).toBeVisible();
      await expect
        .element(screen.getByRole("link", { name: /notification/i }))
        .toBeVisible();
    });
  }
});
