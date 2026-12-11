import {
  CoreAdminContext,
  ResourceDefinitionContextProvider,
  type DataProvider,
} from "ra-core";
import fakeDataProvider from "ra-data-fakerest";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it } from "vitest";
import { render } from "vitest-browser-react";
import { page, userEvent } from "vitest/browser";

import {
  CalendarApiContext,
  type CalendarApi,
} from "../calendar/views/calendarApi";
import type { CalendarEvent } from "../calendar/views/recurrence";
import { addDays, dayKey, fieldsIn } from "../calendar/views/zonedTime";
import type { Mailbox } from "../mail/mailbox-switch/mailApi";
import { i18nProvider } from "../providers/commons/i18nProvider";
import { DashboardView } from "./Dashboard";
import type { HomeMailApi } from "./useHomeCounts";

const DAY = 86_400_000;
const dueSoon = new Date(Date.now() + 3600_000).toISOString();
const yesterday = new Date(Date.now() - 2 * DAY).toISOString();
const tomorrow = new Date(Date.now() + DAY).toISOString();

const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const todayKey = dayKey(fieldsIn(Date.now(), zone));
const tomorrowKey = addDays(todayKey, 1);

const inbox: Mailbox = {
  id: "box-inbox",
  name: "Inbox",
  parentId: null,
  role: "inbox",
  sortOrder: 0,
  totalEmails: 12,
  unreadEmails: 3,
  isSubscribed: true,
};
const junk: Mailbox = {
  ...inbox,
  id: "box-junk",
  name: "Junk",
  role: "junk",
  unreadEmails: 9,
};
const account = { accountId: "acc-1", email: "me@example.test" };

const eventsOfTheDay: CalendarEvent[] = [
  {
    id: "e1",
    title: "Visite",
    start: `${todayKey}T12:00:00`,
    duration: "PT1H",
  },
  {
    id: "e2",
    title: "Annulé",
    start: `${todayKey}T15:00:00`,
    duration: "PT1H",
    status: "cancelled",
  },
  {
    id: "e3",
    title: "Demain",
    start: `${tomorrowKey}T09:00:00`,
    duration: "PT1H",
  },
];

// The in-memory provider does not know the `field@operator` filters of the
// records API: drop them, the screen filters the rows again itself.
const withoutOperators = (provider: DataProvider): DataProvider => ({
  ...provider,
  getList: (resource, params) =>
    provider.getList(resource, {
      ...params,
      filter: Object.fromEntries(
        Object.entries(params.filter ?? {}).filter(
          ([key]) => !key.includes("@"),
        ),
      ),
    }),
});

type Options = {
  tasks?: object[];
  activity?: object[];
  deals?: object[];
  mailboxes?: Mailbox[];
  events?: CalendarEvent[];
  mailApi?: HomeMailApi;
  /** With `routed`, contacts have a page, so that a reference to one is a link, as in the application. */
  routed?: boolean;
};

const renderHome = ({
  tasks = [],
  activity = [],
  deals = [],
  mailboxes = [],
  events = [],
  mailApi,
  routed = false,
}: Options = {}) => {
  const calendarApi: CalendarApi = {
    listAccounts: async () => [account],
    listCalendars: async () => [],
    listEventsBefore: async () => events,
  };
  const mail: HomeMailApi = mailApi ?? {
    listAccounts: async () => [account],
    listMailboxes: async () => mailboxes,
  };
  return render(
    <MemoryRouter>
      <CoreAdminContext
        dataProvider={withoutOperators(
          fakeDataProvider({
            tasks,
            deals,
            contacts: [{ id: 1, first_name: "Alice", last_name: "Martin" }],
            users: [
              { id: 1, email: "me@example.test", role: "user" },
              { id: 2, email: "bob@example.test", role: "user" },
            ],
            activity_log: activity,
          }),
        )}
        i18nProvider={i18nProvider}
        authProvider={{
          login: async () => {},
          logout: async () => {},
          checkAuth: async () => {},
          checkError: async () => {},
          getPermissions: async () => ({}),
          getIdentity: async () => ({
            id: "me@example.test",
            fullName: "Me",
          }),
        }}
      >
        <ResourceDefinitionContextProvider
          definitions={
            routed
              ? { contacts: { name: "contacts", hasShow: true, hasEdit: true } }
              : {}
          }
        >
          <CalendarApiContext.Provider value={calendarApi}>
            <DashboardView mailApi={mail} />
          </CalendarApiContext.Provider>
        </ResourceDefinitionContextProvider>
      </CoreAdminContext>
    </MemoryRouter>,
  );
};

const cardText = (id: string) =>
  document.querySelector(`[data-testid="home-card-${id}"]`)?.textContent ??
  null;
const summaryLinks = () =>
  document.querySelectorAll('[data-testid="home-summary"] a');

afterEach(async () => {
  await page.viewport(1280, 800);
});

describe("Home page", () => {
  it("has no installation assistant and speaks the shell language", async () => {
    const screen = await renderHome();

    await expect
      .element(screen.getByRole("heading", { name: "Accueil", level: 1 }))
      .toBeInTheDocument();
    await expect.element(screen.getByText(/^Bonjour/)).toBeVisible();
    await expect
      .element(screen.getByRole("heading", { name: "Mes prochaines tâches" }))
      .toBeVisible();
    await expect
      .element(screen.getByRole("heading", { name: "Dernière activité" }))
      .toBeVisible();
    const text = document.body.textContent ?? "";
    expect(text).not.toContain("Installer Atomic CRM");
    expect(text).not.toContain("Et ensuite ?");
    expect(text).not.toContain("Install Atomic CRM");
    expect(text).not.toContain("undefined");
  });

  it("shows the user's real tasks, not placeholders", async () => {
    const screen = await renderHome({
      tasks: [
        {
          id: 1,
          text: "Rappeler Alice",
          due_date: dueSoon,
          done_date: null,
          contact_id: 1,
          sales_id: null,
          owner_id: 1,
          type: "Call",
        },
      ],
    });

    await expect.element(screen.getByText(/Rappeler Alice/)).toBeVisible();
  });

  it("lists only the signed-in user's tasks as next tasks", async () => {
    const screen = await renderHome({
      tasks: [
        {
          id: 1,
          text: "Rappeler Alice",
          due_date: dueSoon,
          done_date: null,
          contact_id: 1,
          owner_id: 1,
        },
        {
          id: 2,
          text: "Tâche de Bob",
          due_date: dueSoon,
          done_date: null,
          contact_id: 1,
          owner_id: 2,
        },
      ],
    });

    await expect.element(screen.getByText(/Rappeler Alice/)).toBeVisible();
    await expect
      .element(screen.getByText(/Tâche de Bob/))
      .not.toBeInTheDocument();
  });

  it("says so when there is no recent activity", async () => {
    const screen = await renderHome();

    await expect
      .element(screen.getByText("Aucune activité récente."))
      .toBeVisible();
  });

  it("hides the empty-activity message when there is activity", async () => {
    const screen = await renderHome({
      activity: [
        {
          id: 1,
          type: "contact.created",
          date: dueSoon,
          company_id: 1,
          sales_id: 1,
          contact: { id: 1, first_name: "Alice", last_name: "Martin" },
        },
      ],
    });

    await expect
      .element(screen.getByRole("heading", { name: "Dernière activité" }))
      .toBeVisible();
    await expect
      .element(screen.getByText("Aucune activité récente."))
      .not.toBeInTheDocument();
  });
});

describe("Home page: summary cards (A1, A2)", () => {
  it("counts the unread mail of the inbox only", async () => {
    await renderHome({ mailboxes: [inbox, junk] });

    await expect.poll(() => cardText("mail")).toBe("Courrier non lu3");
  });

  it("counts today's events, leaving out cancelled ones and other days", async () => {
    await renderHome({ events: eventsOfTheDay });

    await expect.poll(() => cardText("events")).toBe("Événements aujourd'hui1");
  });

  it("counts today's occurrence of a recurring event (UI-20)", async () => {
    const weekly: CalendarEvent = {
      id: "e4",
      title: "Point hebdo",
      start: `${addDays(todayKey, -7)}T09:00:00`,
      duration: "PT1H",
      recurrenceRules: [{ frequency: "weekly", interval: 1 }],
    };
    await renderHome({ events: [...eventsOfTheDay, weekly] });

    await expect.poll(() => cardText("events")).toBe("Événements aujourd'hui2");
  });

  it("does not count a cancelled occurrence of a recurring event (UI-20)", async () => {
    const weekly: CalendarEvent = {
      id: "e4",
      title: "Point hebdo",
      start: `${addDays(todayKey, -7)}T09:00:00`,
      duration: "PT1H",
      recurrenceRules: [{ frequency: "weekly", interval: 1 }],
      recurrenceOverrides: {
        [`${todayKey}T09:00:00`]: { excluded: true },
      },
    };
    await renderHome({ events: [...eventsOfTheDay, weekly] });

    await expect.poll(() => cardText("events")).toBe("Événements aujourd'hui1");
  });

  it("counts the user's own open tasks that are overdue", async () => {
    await renderHome({
      tasks: [
        {
          id: 1,
          text: "En retard",
          due_date: yesterday,
          done_date: null,
          contact_id: 1,
          owner_id: 1,
        },
        {
          id: 2,
          text: "Faite",
          due_date: yesterday,
          done_date: yesterday,
          contact_id: 1,
          owner_id: 1,
        },
        {
          id: 3,
          text: "À venir",
          due_date: tomorrow,
          done_date: null,
          contact_id: 1,
          owner_id: 1,
        },
        {
          id: 4,
          text: "De Bob",
          due_date: yesterday,
          done_date: null,
          contact_id: 1,
          owner_id: 2,
        },
      ],
    });

    await expect.poll(() => cardText("tasks")).toBe("Tâches en retard1");
  });

  it("counts open deals and adds up their amount, leaving out won, lost and archived deals", async () => {
    await renderHome({
      deals: [
        { id: 1, name: "A", stage: "opportunity", amount: 5000, index: 0 },
        { id: 2, name: "B", stage: "proposal-sent", amount: 7000, index: 1 },
        { id: 3, name: "C", stage: "won", amount: 90000, index: 2 },
        { id: 4, name: "D", stage: "lost", amount: 80000, index: 3 },
        {
          id: 5,
          name: "E",
          stage: "opportunity",
          amount: 70000,
          index: 4,
          archived_at: yesterday,
        },
      ],
    });

    // 2 open deals, 12 000 in total
    await expect
      .poll(() => cardText("deals"))
      .toMatch(/^Affaires ouvertes2.*12/);
  });

  it("opens the screen each card counts", async () => {
    await renderHome({
      mailboxes: [inbox],
      events: eventsOfTheDay,
      deals: [{ id: 1, name: "A", stage: "opportunity", amount: 1, index: 0 }],
      tasks: [
        {
          id: 1,
          text: "En retard",
          due_date: yesterday,
          done_date: null,
          contact_id: 1,
          owner_id: 1,
        },
      ],
    });

    await expect.poll(() => summaryLinks().length).toBe(4);
    const hrefs = Array.from(summaryLinks()).map((link) =>
      link.getAttribute("href"),
    );
    expect(hrefs).toEqual([
      "/mail",
      `/calendar?date=${todayKey}`,
      "/tasks",
      "/deals",
    ]);
  });

  it("shows an error with a retry on the card whose count failed to load, the other cards stay", async () => {
    let calls = 0;
    await renderHome({
      events: eventsOfTheDay,
      mailApi: {
        listAccounts: async () => {
          calls += 1;
          if (calls === 1) throw new Error("boom");
          return [account];
        },
        listMailboxes: async () => [inbox],
      },
    });

    const retry = page
      .getByTestId("home-card-mail")
      .getByRole("button", { name: "Réessayer" });
    await expect.element(retry).toBeVisible();
    await expect.poll(() => cardText("events")).toBe("Événements aujourd'hui1");

    await retry.click();

    await expect.poll(() => cardText("mail")).toBe("Courrier non lu3");
  });
});

describe("Home page: empty cards and links (A3, A5)", () => {
  it("shows an empty state in each card that has nothing to count", async () => {
    await renderHome({
      mailboxes: [{ ...inbox, unreadEmails: 0 }],
    });

    // Every tile shows its figure, 0 included, with one short line under it.
    await expect
      .poll(() => cardText("mail"))
      .toBe("Courrier non lu0Rien pour l'instant");
    await expect
      .poll(() => cardText("events"))
      .toBe("Événements aujourd'hui0Rien pour l'instant");
    await expect
      .poll(() => cardText("tasks"))
      .toBe("Tâches en retard0Rien pour l'instant");
    await expect
      .poll(() => cardText("deals"))
      .toBe("Affaires ouvertes0Rien pour l'instant");
  });

  it("has no link without a visible text, and no shortcut row duplicating the sidebar", async () => {
    await renderHome({
      mailboxes: [inbox],
      events: eventsOfTheDay,
      deals: [{ id: 1, name: "A", stage: "opportunity", amount: 1, index: 0 }],
      tasks: [
        {
          id: 1,
          text: "En retard",
          due_date: yesterday,
          done_date: null,
          contact_id: 1,
          owner_id: 1,
        },
      ],
    });
    await expect.poll(() => summaryLinks().length).toBe(4);

    const links = Array.from(document.querySelectorAll("a"));
    expect(links.length).toBeGreaterThan(4);
    expect(links.filter((link) => !link.textContent?.trim())).toEqual([]);
    expect(document.querySelector('[data-testid="home-shortcuts"]')).toBeNull();
  });

  it("shows keyboard focus on the card link itself, never on a container", async () => {
    await renderHome({ mailboxes: [inbox] });
    await expect.poll(() => summaryLinks().length).toBeGreaterThan(0);

    const card = document.querySelector<HTMLElement>(
      '[data-testid="home-card-mail"]',
    )!;
    // The reset action of the header comes first in the tab order.
    for (let step = 0; step < 3 && document.activeElement !== card; step++) {
      await userEvent.tab();
    }
    expect(document.activeElement).toBe(card);

    const grid = document.querySelector('[data-testid="home-summary"]')!;
    expect(getComputedStyle(grid).outlineStyle).toBe("none");
    expect(getComputedStyle(card).outlineWidth).toBe("2px");
  });
});

describe("Home page: grid (A6)", () => {
  it.each([
    { width: 1440, columns: 4 },
    { width: 768, columns: 2 },
    { width: 390, columns: 1 },
  ])(
    "lays the summary cards out in $columns column(s) at $width px",
    async ({ width, columns }) => {
      await page.viewport(width, 900);
      const screen = await renderHome({ mailboxes: [inbox] });
      await expect.element(screen.getByTestId("home-summary")).toBeVisible();

      const grid = screen.getByTestId("home-summary").element();
      expect(
        getComputedStyle(grid).gridTemplateColumns.split(" "),
      ).toHaveLength(columns);
    },
  );
});

describe("Home page: touch targets (A7)", () => {
  it.each([360, 390, 430])(
    "gives every link of the start page a 44 px touch target at %i px, with no horizontal scroll",
    async (width) => {
      await page.viewport(width, 844);
      const screen = await renderHome({
        mailboxes: [inbox],
        events: eventsOfTheDay,
        deals: [
          { id: 1, name: "A", stage: "opportunity", amount: 1, index: 0 },
        ],
        tasks: [
          {
            id: 1,
            text: "Rappeler Alice",
            due_date: yesterday,
            done_date: null,
            contact_id: 1,
            owner_id: 1,
          },
        ],
        activity: [
          {
            id: 1,
            type: "company.created",
            date: dueSoon,
            sales_id: 2,
            company: { id: 7, name: "Boulangerie Martin" },
          },
        ],
      });

      await expect
        .element(screen.getByRole("link", { name: "Boulangerie Martin" }))
        .toBeVisible();
      await expect.poll(() => summaryLinks().length).toBe(4);
      const links = Array.from(
        document.querySelectorAll<HTMLElement>("a"),
      ).filter((link) => link.getClientRects().length > 0);
      const small = links
        .filter((link) => link.getBoundingClientRect().height < 44)
        .map((link) => link.textContent);
      expect(links.length).toBeGreaterThan(5);
      expect(small).toEqual([]);
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
    },
  );
});

describe("Home page: activity by day (A4)", () => {
  const company = (id: number, name: string, date: string) => ({
    id,
    type: "company.created",
    date,
    sales_id: 2,
    company: { id, name },
  });

  it("puts a heading for today and one for an older day, each over its own rows", async () => {
    // Midday today, so the test does not depend on how close to midnight it runs
    // (now + 1 h lands on tomorrow after 23:00 local time).
    const midday = new Date();
    midday.setHours(12, 0, 0, 0);
    const old = new Date(midday.getTime() - 3 * DAY).toISOString();
    const screen = await renderHome({
      activity: [
        company(1, "Boulangerie Récente", midday.toISOString()),
        company(2, "Boulangerie Ancienne", old),
      ],
    });

    await expect
      .element(screen.getByRole("heading", { name: "Aujourd'hui", level: 3 }))
      .toBeVisible();
    await expect
      .element(screen.getByRole("link", { name: "Boulangerie Ancienne" }))
      .toBeVisible();
    const headings = Array.from(
      document.querySelectorAll('[data-widget="activity"] h3'),
    );
    expect(headings).toHaveLength(2);
    const [first, second] = headings;
    const rowsOf = (heading: Element) =>
      heading.nextElementSibling?.textContent ?? "";
    expect(rowsOf(first)).toContain("Boulangerie Récente");
    expect(rowsOf(first)).not.toContain("Boulangerie Ancienne");
    expect(rowsOf(second)).toContain("Boulangerie Ancienne");
  });

  it("names yesterday 'Hier'", async () => {
    const screen = await renderHome({
      activity: [
        company(
          1,
          "Boulangerie d'hier",
          new Date(Date.now() - DAY).toISOString(),
        ),
      ],
    });

    await expect
      .element(screen.getByRole("heading", { name: "Hier", level: 3 }))
      .toBeVisible();
  });

  it("loads 20 more rows on demand", async () => {
    const screen = await renderHome({
      activity: Array.from({ length: 22 }, (_, index) =>
        company(
          index + 1,
          `Société ${index + 1}`,
          new Date(Date.now() - index * 1000).toISOString(),
        ),
      ),
    });

    await expect
      .element(screen.getByRole("link", { name: "Société 1", exact: true }))
      .toBeVisible();
    await expect
      .element(screen.getByRole("link", { name: "Société 22", exact: true }))
      .not.toBeInTheDocument();

    await screen.getByRole("button", { name: "Charger plus" }).click();

    await expect
      .element(screen.getByRole("link", { name: "Société 22", exact: true }))
      .toBeVisible();
    await expect
      .element(screen.getByRole("button", { name: "Charger plus" }))
      .not.toBeInTheDocument();
  });
});

describe("Home page: avatars of the activity", () => {
  const noteActivity = [
    {
      id: 1,
      type: "contactNote.created",
      date: dueSoon,
      sales_id: 2,
      contactNote: {
        id: 5,
        contact_id: 1,
        text: "Appel de 20 minutes",
        date: dueSoon,
        sales_id: 2,
      },
    },
  ];

  it("does not make the 20 px avatar a second link next to the name", async () => {
    await page.viewport(390, 844);
    const screen = await renderHome({ activity: noteActivity, routed: true });
    await expect.element(screen.getByText(/Appel de 20 minutes/)).toBeVisible();
    await expect
      .poll(() => document.querySelector("[data-slot=avatar]"))
      .not.toBeNull();
    // the name next to it is the link to the same contact
    await expect
      .element(screen.getByRole("link", { name: "Alice Martin" }))
      .toBeVisible();

    expect(document.querySelector("a [data-slot=avatar]")).toBeNull();
  });

  it("writes the initials at 12 px, never below 11.5 px", async () => {
    await page.viewport(390, 844);
    const screen = await renderHome({ activity: noteActivity });
    await expect.element(screen.getByText(/Appel de 20 minutes/)).toBeVisible();
    await expect
      .poll(() => document.querySelector("[data-slot=avatar-fallback]"))
      .not.toBeNull();
    const initials = document.querySelector<HTMLElement>(
      "[data-slot=avatar-fallback]",
    )!;
    expect(
      parseFloat(getComputedStyle(initials).fontSize),
    ).toBeGreaterThanOrEqual(11.5);
  });
});

describe("Home page: resizable widgets", () => {
  const widget = (id: string) =>
    document.querySelector<HTMLElement>(`[data-widget="${id}"]`);

  it("changes a widget size, keeps it after a reload and resets it", async () => {
    window.localStorage.clear();
    await page.viewport(1440, 900);
    const first = await renderHome({ mailboxes: [inbox] });
    await expect.poll(() => widget("agenda")?.dataset.size).toBe("S");

    await page
      .getByRole("button", { name: /Changer la taille de « Agenda du jour »/ })
      .click();
    await expect.poll(() => widget("agenda")?.dataset.size).toBe("M");

    await first.unmount();
    await renderHome({ mailboxes: [inbox] });
    await expect.poll(() => widget("agenda")?.dataset.size).toBe("M");

    await page
      .getByRole("button", { name: "Réinitialiser la disposition" })
      .click();
    await expect.poll(() => widget("agenda")?.dataset.size).toBe("S");
    expect(
      Object.keys(window.localStorage).filter((key) =>
        key.startsWith("cosmo:home-layout"),
      ),
    ).toEqual([]);
  });

  it("lists the latest unread subjects with their sender, and today's events", async () => {
    window.localStorage.clear();
    await renderHome({
      mailboxes: [inbox],
      events: eventsOfTheDay,
      mailApi: {
        listAccounts: async () => [account],
        listMailboxes: async () => [inbox],
        listMessages: async () => ({
          total: 1,
          position: 0,
          items: [
            {
              id: "m1",
              threadId: null,
              mailboxIds: {},
              keywords: {},
              from: [
                { name: "Camille Martin", email: "camille.martin@exemple.fr" },
              ],
              subject: "Devis à valider",
              preview: "",
              receivedAt: new Date().toISOString(),
              size: 1,
              hasAttachment: false,
            },
          ],
        }),
      },
    });
    await expect
      .element(page.getByRole("link", { name: /Devis à valider/ }))
      .toBeVisible();
    await expect
      .element(page.getByRole("link", { name: /Camille Martin/ }))
      .toBeVisible();
    await expect
      .element(page.getByRole("link", { name: /Visite/ }))
      .toBeVisible();
  });

  it("shows compact empty states when there is nothing to list", async () => {
    window.localStorage.clear();
    await renderHome({ mailboxes: [inbox] });
    await expect
      .element(page.getByText("Aucun courrier non lu."))
      .toBeVisible();
    await expect
      .element(page.getByText("Aucune affaire ouverte."))
      .toBeVisible();
    await expect
      .element(page.getByText("Rien au programme aujourd'hui."))
      .toBeVisible();
  });
});
