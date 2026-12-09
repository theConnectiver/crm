import { CoreAdminContext, memoryStore, TestMemoryRouter } from "ra-core";
import { render } from "vitest-browser-react";
import { afterEach } from "vitest";
import { page } from "vitest/browser";

import { ThemeProviderContext } from "@/components/admin/theme-context";
import { Toaster } from "@/components/ui/sonner";

import { testI18nProvider } from "../providers/commons/i18nProvider";
import { ReglagesPage } from "./ReglagesPage";
import type {
  AutoReply,
  CrmSession,
  Filter,
  SettingsApi,
  SettingsIdentity,
} from "./settingsApi";

// An in-memory stand-in for the server: the screen is tested through what it shows.
const memoryApi = (
  seed: {
    sessions?: CrmSession[];
    filters?: (Filter & { content: string })[];
  } = {},
) => {
  let identities: SettingsIdentity[] = [
    { id: "i1", name: "Alice", email: "alice@example.test", signatureHtml: "" },
  ];
  let autoReply: AutoReply = {
    isEnabled: false,
    fromDate: null,
    toDate: null,
    subject: null,
    textBody: null,
  };
  let sessions = seed.sessions ?? [];
  let filters = seed.filters ?? [];
  let n = 0;
  const api: SettingsApi = {
    accounts: async () => [{ accountId: "acc-a", email: "alice@example.test" }],
    identities: async () => identities,
    mailboxes: async () => [
      { id: "m1", name: "Inbox" },
      { id: "m2", name: "Work" },
    ],
    saveSignature: async (_a, id, html) => {
      identities = identities.map((i) =>
        i.id === id ? { ...i, signatureHtml: html } : i,
      );
      return { signatureHtml: html };
    },
    autoReply: async () => autoReply,
    saveAutoReply: async (_a, value) => (autoReply = value),
    filters: async () => filters.map(({ content: _c, ...f }) => f),
    filter: async (_a, id) => filters.find((f) => f.id === id)!,
    createFilter: async (_a, input) => {
      n += 1;
      const created = { id: `f${n}`, ...input };
      if (input.isActive)
        filters = filters.map((f) => ({ ...f, isActive: false }));
      filters = [...filters, created];
      return created;
    },
    updateFilter: async (_a, id, input) => {
      filters = filters.map((f) => (f.id === id ? { ...f, ...input } : f));
      return filters.find((f) => f.id === id)!;
    },
    setFilterActive: async (_a, id, isActive) => {
      // One script is active at a time: turning one on turns the others off.
      filters = filters.map((f) => ({
        ...f,
        isActive: f.id === id ? isActive : isActive ? false : f.isActive,
      }));
      return filters.find((f) => f.id === id)!;
    },
    deleteFilter: async (_a, id) => {
      filters = filters.filter((f) => f.id !== id);
    },
    pushDeviceHashes: async () => [],
    pushPublicKey: async () => "",
    subscribePush: async () => {},
    unsubscribePush: async () => {},
    intakePrefs: async () => ({
      autoInvitations: true,
      autoAppointments: true,
    }),
    saveIntakePrefs: async (prefs) => prefs,
    pushPrefs: async () => ({
      mail: true,
      invitation: true,
      reminder: true,
      overdue: true,
    }),
    savePushPrefs: async (prefs) => prefs,
    testPush: async () => ({ sent: 1, failed: 0 }),
    sessions: async () => sessions,
    revokeAllAccess: async () => ({ grants: 0, keys: 0 }),
    closeSession: async (id) => {
      sessions = sessions.filter((s) => s.id !== id);
    },
  };
  return api;
};

const renderPage = (api: SettingsApi, entry = "/settings") =>
  render(
    <TestMemoryRouter initialEntries={[entry]}>
      <CoreAdminContext
        i18nProvider={testI18nProvider}
        store={memoryStore()}
        authProvider={{
          login: async () => {},
          logout: async () => {},
          checkAuth: async () => {},
          checkError: async () => {},
          getIdentity: async () => ({
            id: "alice@example.test",
            fullName: "alice@example.test",
          }),
        }}
        dataProvider={
          {
            getOne: async () => ({
              data: { id: "alice@example.test", role: "user" },
            }),
          } as never
        }
      >
        <Toaster />
        <ThemeProviderContext.Provider
          value={{ theme: "system", setTheme: () => {} }}
        >
          <ReglagesPage api={api} />
        </ThemeProviderContext.Provider>
      </CoreAdminContext>
    </TestMemoryRouter>,
  );

const noOutline = (el: Element) => {
  const style = getComputedStyle(el);
  return style.outlineStyle === "none" || style.outlineWidth === "0px";
};

/** The outline width of the field container once `el` has the focus. */
const outlineWhenFocused = (
  target: { element: () => Element },
  container: (el: HTMLElement) => HTMLElement,
) => {
  // Looked up again on every call: a re-render may have replaced the node.
  const el = target.element() as HTMLElement;
  el.focus();
  return getComputedStyle(container(el)).outlineWidth;
};

const open = (tab: string) =>
  page.getByRole("button", { name: tab, exact: true }).click();

const SECTIONS = [
  "Profile",
  "Signature",
  "Auto-reply",
  "Rules",
  "Appearance",
  "Notifications",
  "Sessions",
];

describe("settings page", () => {
  it("shows who is signed in from the users table on the first tab", async () => {
    const screen = await renderPage(memoryApi());

    await expect
      .element(screen.getByText("alice@example.test").first())
      .toBeVisible();
    await expect
      .element(screen.getByText("User", { exact: true }))
      .toBeVisible();
  });

  it("saves the signature and shows it again after the tab is reopened", async () => {
    const screen = await renderPage(memoryApi());
    await open("Signature");

    await page.getByRole("textbox", { name: "Signature" }).fill("Alice\nCosmo");
    await page.getByRole("button", { name: "Save" }).click();
    await expect.element(screen.getByText("Saved.")).toBeVisible();

    await open("Profile");
    await open("Signature");
    await expect
      .element(page.getByRole("textbox", { name: "Signature" }))
      .toHaveValue("Alice\nCosmo");
  });

  it("turns the auto-reply on with its message and keeps it on reload", async () => {
    const api = memoryApi();
    const screen = await renderPage(api);
    await open("Auto-reply");

    await page.getByLabelText("Reply automatically", { exact: false }).click();
    await expect
      .element(screen.getByText("Write the message to send", { exact: false }))
      .toBeVisible();
    await page.getByLabelText("Message").fill("Back on Monday.");
    await page.getByLabelText("Subject").fill("Away");
    await page.getByRole("button", { name: "Save" }).click();
    await expect.element(screen.getByText("Saved.")).toBeVisible();

    expect(await api.autoReply("acc-a")).toMatchObject({
      isEnabled: true,
      subject: "Away",
      textBody: "Back on Monday.",
    });
  });

  it("builds a rule, saves it as active and offers no way to reorder rules", async () => {
    const api = memoryApi();
    const screen = await renderPage(api);
    await open("Rules");

    await expect.element(screen.getByText("No rule.")).toBeVisible();
    await page.getByRole("button", { name: "New rule" }).click();
    await page.getByLabelText("Rule name").fill("Boss to Work");
    await page.getByLabelText("Value").fill("boss@x.test");
    await page.getByRole("combobox", { name: /^Folder/ }).selectOptions("Work");
    await expect
      .element(
        screen.getByText('header :contains "from" "boss@x.test"', {
          exact: false,
        }),
      )
      .toBeVisible();
    await page.getByRole("button", { name: "Save the rule" }).click();

    await expect
      .element(screen.getByRole("checkbox", { name: "Turn on Boss to Work" }))
      .toBeChecked();
    expect((await api.filters("acc-a"))[0]).toMatchObject({ isActive: true });
    expect(
      page.getByRole("button", { name: /move (up|down)|reorder/i }).elements(),
    ).toHaveLength(0);
  });

  it("turning a second rule on turns the first one off", async () => {
    const api = memoryApi({
      filters: [
        { id: "a", name: "First", isActive: true, content: "discard;" },
        { id: "b", name: "Second", isActive: false, content: "discard;" },
      ],
    });
    const screen = await renderPage(api);
    await open("Rules");

    await page.getByRole("checkbox", { name: "Turn on Second" }).click();

    await expect
      .element(screen.getByRole("checkbox", { name: "Turn on Second" }))
      .toBeChecked();
    await expect
      .element(screen.getByRole("checkbox", { name: "Turn on First" }))
      .not.toBeChecked();
  });

  it("opens a script written elsewhere as raw text and saves it back unchanged", async () => {
    const api = memoryApi({
      filters: [
        { id: "a", name: "Old", isActive: true, content: 'fileinto "X";' },
      ],
    });
    const saved: string[] = [];
    const update = api.updateFilter;
    api.updateFilter = async (account, id, input) => {
      saved.push(input.content);
      return update(account, id, input);
    };
    const screen = await renderPage(api);
    await open("Rules");

    await page.getByRole("button", { name: /^Old/ }).click();
    await expect
      .element(screen.getByRole("textbox", { name: "Sieve script" }))
      .toHaveValue('fileinto "X";');
    await page.getByRole("button", { name: "Save the rule" }).click();

    await expect.poll(() => saved).toEqual(['fileinto "X";']);
  });

  it("carries the focus outline on the field container, not on the text box or the list", async () => {
    const screen = await renderPage(memoryApi());
    await open("Auto-reply");

    // The panel loads its data after the tab opens: wait for the field to be
    // on screen before taking the element, never read it right after the click.
    const subject = screen.getByRole("textbox", { name: "Subject" });
    await expect.element(subject).toBeVisible();
    const box = (el: Element) =>
      el.closest<HTMLElement>('[data-slot="input-group"]')!;
    await expect.element(subject).toBeVisible();
    // The outline only exists while the element is focused, and the panel
    // re-renders when its data lands: focus inside the poll so a focus lost to
    // that render is taken again, instead of reading a one-shot focus() that
    // may already be gone.
    await expect.poll(() => outlineWhenFocused(subject, box)).toBe("2px");
    expect(noOutline(subject.element())).toBe(true);

    await open("Rules");
    await page.getByRole("button", { name: "New rule" }).click();
    const field = screen.getByRole("combobox", { name: /^Field/ });
    await expect.element(field).toBeVisible();
    await expect
      .poll(() =>
        outlineWhenFocused(field, (el) =>
          el.closest<HTMLElement>('[data-slot="field-box"]')!,
        ),
      )
      .toBe("2px");
    expect(noOutline(field.element())).toBe(true);
  });

  it("marks the current session and closes another one", async () => {
    const screen = await renderPage(
      memoryApi({
        sessions: [
          {
            id: "s1",
            createdAt: 1_700_000_000_000,
            lastSeenAt: 1_700_000_100_000,
            current: true,
            device: "Windows",
            browser: "Chrome",
          },
          {
            id: "s2",
            createdAt: 1_690_000_000_000,
            lastSeenAt: 1_690_000_100_000,
            current: false,
            device: "Android",
            browser: "Firefox",
          },
        ],
      }),
    );
    await open("Sessions");

    await expect.element(screen.getByText("Current session")).toBeVisible();
    await expect
      .element(screen.getByRole("button", { name: /^Close the session/ }))
      .toBeVisible();
    await page.getByRole("button", { name: /^Close the session/ }).click();

    await expect
      .element(screen.getByRole("button", { name: /^Close the session/ }))
      .not.toBeInTheDocument();
    await expect.element(screen.getByText("Current session")).toBeVisible();
  });

  it("shows the tinted chip on the open section only, the other rows keep a bare icon", async () => {
    const screen = await renderPage(memoryApi(), "/settings?tab=rules");

    const nav = screen.getByRole("navigation", { name: "Sections" });
    await expect.element(nav).toBeVisible();
    const rows = Array.from(
      (nav.element() as HTMLElement).querySelectorAll("button"),
    );
    const chipped = rows.filter((row) =>
      row.querySelector('[data-slot="icon-chip"]'),
    );
    expect(chipped).toHaveLength(1);
    expect(chipped[0].getAttribute("aria-current")).toBe("page");
  });

  it("keeps the sections in a left tile (220 px of rows) with the open one on the right", async () => {
    const screen = await renderPage(memoryApi());

    const nav = screen.getByRole("navigation", { name: "Sections" });
    await expect.element(nav).toBeVisible();
    const column = (nav.element() as HTMLElement).getBoundingClientRect();
    expect(column.width).toBe(220);
    const profile = screen.getByRole("region", {
      name: "Profile",
      exact: true,
    });
    await expect.element(profile).toBeVisible();
    expect(
      (profile.element() as HTMLElement).getBoundingClientRect().left,
    ).toBeGreaterThanOrEqual(column.right);
    await expect
      .element(screen.getByRole("button", { name: "Profile", exact: true }))
      .toHaveAttribute("aria-current", "page");
  });

  it("offers an Import row that leads to the import page", async () => {
    const screen = await renderPage(memoryApi());

    await expect
      .element(screen.getByRole("link", { name: "Import", exact: true }))
      .toHaveAttribute("href", "/import");
  });

  it("confirms a save with a toast and writes no text in the section", async () => {
    const screen = await renderPage(memoryApi());
    await open("Signature");

    await page.getByRole("textbox", { name: "Signature" }).fill("Alice");
    await page.getByRole("button", { name: "Save" }).click();

    await expect.element(screen.getByText("Saved.")).toBeVisible();
    expect(
      page
        .getByRole("region", { name: "Signature", exact: true })
        .getByText("Saved.")
        .elements(),
    ).toHaveLength(0);
  });
});

describe("settings page on a phone", () => {
  afterEach(() => page.viewport(1280, 800));

  it.each([360, 390, 430])(
    "lists the sections with chevrons, each at least 44 px high and unclipped, at %i px",
    async (width) => {
      await page.viewport(width, 844);
      const screen = await renderPage(memoryApi());

      await expect
        .element(screen.getByRole("heading", { name: "Settings", level: 1 }))
        .toBeVisible();
      const rows = [
        ...SECTIONS.map((name) =>
          page.getByRole("button", { name, exact: true }),
        ),
        page.getByRole("link", { name: "Import", exact: true }),
      ];
      for (const row of rows) {
        await expect.element(row).toBeVisible();
        const el = row.element() as HTMLElement;
        expect(el.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
        expect(el.scrollWidth).toBeLessThanOrEqual(el.clientWidth);
        expect(el.querySelector("svg")).not.toBeNull();
      }
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(
        window.innerWidth,
      );
      expect(page.getByText("alice@example.test").elements()).toHaveLength(0);
    },
  );

  it("opens a section under a back icon and returns to the list", async () => {
    await page.viewport(390, 844);
    const screen = await renderPage(memoryApi());

    await page.getByRole("button", { name: "Sessions", exact: true }).click();
    await expect
      .element(screen.getByRole("heading", { name: "Sessions", level: 1 }))
      .toBeVisible();
    await expect.element(screen.getByText("No session.")).toBeVisible();
    const back = page.getByRole("button", { name: "Back", exact: true });
    expect(
      (back.element() as HTMLElement).getBoundingClientRect().height,
    ).toBeGreaterThanOrEqual(44);
    await back.click();

    await expect
      .element(screen.getByRole("heading", { name: "Settings", level: 1 }))
      .toBeVisible();
    await expect
      .element(page.getByRole("button", { name: "Sessions", exact: true }))
      .toBeVisible();
  });

  it("opens the section named in the address straight away", async () => {
    await page.viewport(390, 844);
    const screen = await renderPage(memoryApi(), "/settings?tab=sessions");

    await expect
      .element(screen.getByRole("heading", { name: "Sessions", level: 1 }))
      .toBeVisible();
    expect(
      page.getByRole("button", { name: "Rules", exact: true }).elements(),
    ).toHaveLength(0);
  });
});
