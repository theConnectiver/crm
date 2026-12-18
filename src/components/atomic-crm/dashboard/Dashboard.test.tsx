import {
  CoreAdminContext,
  ResourceDefinitionContextProvider,
  type DataProvider,
} from "ra-core";
import fakeDataProvider from "ra-data-fakerest";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";

import {
  CalendarApiContext,
  type CalendarApi,
} from "../calendar/views/calendarApi";
import type { CalendarEvent } from "../calendar/views/recurrence";

import type { Mailbox } from "../mail/mailbox-switch/mailApi";
import { i18nProvider } from "../providers/commons/i18nProvider";
import { DashboardView } from "./Dashboard";
import type { HomeMailApi } from "./useHomeCounts";

const DAY = 86_400_000;
// Fixed local noon: "one hour from now" stays today whatever the real time of
// the run (now + 1 h lands on tomorrow after 23:00 local time).
const NOW = new Date(2026, 5, 15, 12, 0, 0);
const dueSoon = new Date(NOW.getTime() + 3600_000).toISOString();

const account = { accountId: "acc-1", email: "me@example.test" };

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

beforeEach(() => {
  // Only the clock is faked: timers and promises keep running for the screen.
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});

afterEach(async () => {
  vi.useRealTimers();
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
      .element(screen.getByRole("heading", { name: "À faire maintenant" }))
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

    // A task due today is listed in the agenda and in the do-now list.
    await expect
      .element(screen.getByText(/Rappeler Alice/).first())
      .toBeVisible();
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

    // A task due today is listed in the agenda and in the do-now list.
    await expect
      .element(screen.getByText(/Rappeler Alice/).first())
      .toBeVisible();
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
    const headings = Array.from(document.querySelectorAll("h3"));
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
