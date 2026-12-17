import {
  CoreAdminContext,
  ResourceDefinitionContextProvider,
  type DataProvider,
} from "ra-core";
import fakeDataProvider from "ra-data-fakerest";
import { startOfToday } from "date-fns";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-react";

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
const yesterday = new Date(Date.now() - 2 * DAY).toISOString();
const threeDaysAgo = new Date(Date.now() - 3 * DAY).toISOString();
const tomorrow = new Date(Date.now() + DAY).toISOString();
const todayMorning = startOfToday().toISOString();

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
const account = { accountId: "acc-1", email: "me@example.test" };

const eventOfToday: CalendarEvent = {
  id: "e1",
  title: "Visite",
  start: `${todayKey}T12:00:00`,
  duration: "PT1H",
};
const eventTomorrow: CalendarEvent = {
  id: "e3",
  title: "Demain",
  start: `${tomorrowKey}T09:00:00`,
  duration: "PT1H",
};

// The in-memory provider does not know the `field@operator` filters of the
// records API: apply the few the cockpit sends here, so totals match the server's.
const matchesOperators = (
  row: Record<string, unknown>,
  filter: Record<string, unknown>,
) =>
  Object.entries(filter).every(([key, value]) => {
    const [field, op] = key.split("@");
    if (op === "is") return (row[field] ?? null) === value;
    if (op === "lt")
      return row[field] != null && String(row[field]) < String(value);
    if (op === "neq") return row[field] !== value;
    if (op === "nin")
      return !String(value)
        .slice(1, -1)
        .split(",")
        .includes(String(row[field]));
    return true;
  });

const withoutOperators = (provider: DataProvider): DataProvider => ({
  ...provider,
  getList: async (resource, params) => {
    const plain = Object.fromEntries(
      Object.entries(params.filter ?? {}).filter(([key]) => !key.includes("@")),
    );
    const all = await provider.getList(resource, {
      ...params,
      pagination: { page: 1, perPage: 100_000 },
      filter: plain,
    });
    const rows = all.data.filter((row) =>
      matchesOperators(row, params.filter ?? {}),
    );
    const { page, perPage } = params.pagination ?? { page: 1, perPage: 25 };
    return {
      data: rows.slice((page - 1) * perPage, page * perPage),
      total: rows.length,
    };
  },
});

type Task = {
  id: number;
  text: string;
  due_date: string | null;
  done_date: string | null;
  contact_id: number;
  owner_id: number;
  type: string;
};

const task = (id: number, text: string, due: string | null): Task => ({
  id,
  text,
  due_date: due,
  done_date: null,
  contact_id: 1,
  owner_id: 1,
  type: "Call",
});

type Options = {
  tasks?: Task[];
  deals?: Record<string, unknown>[];
  events?: CalendarEvent[];
  mailboxes?: Mailbox[];
  /** Spies the data provider: called with the method and the resource of each request. */
  onRequest?: (
    method: "getList" | "getMany",
    resource: string,
    params?: {
      pagination?: { perPage: number };
      filter?: Record<string, unknown>;
    },
  ) => void;
};

const renderCockpit = ({
  tasks = [],
  deals = [],
  events = [],
  mailboxes = [],
  onRequest,
}: Options = {}) => {
  const calendarApi: CalendarApi = {
    listAccounts: async () => [account],
    listCalendars: async () => [],
    listEventsBefore: async () => events,
  };
  const mail: HomeMailApi = {
    listAccounts: async () => [account],
    listMailboxes: async () => mailboxes,
  };
  const base = withoutOperators(
    fakeDataProvider({
      tasks,
      deals,
      contacts: [{ id: 1, first_name: "Alice", last_name: "Martin" }],
      users: [
        { id: 1, email: "me@example.test", role: "user" },
        { id: 2, email: "bob@example.test", role: "user" },
      ],
      activity_log: [],
    }),
  );
  const dataProvider: DataProvider = {
    ...base,
    getList: (resource, params) => {
      onRequest?.("getList", resource, params);
      return base.getList(resource, params);
    },
    getMany: (resource, params) => {
      onRequest?.("getMany", resource);
      return base.getMany(resource, params);
    },
  };
  return render(
    <MemoryRouter>
      <CoreAdminContext
        dataProvider={dataProvider}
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
        <ResourceDefinitionContextProvider definitions={{}}>
          <CalendarApiContext.Provider value={calendarApi}>
            <DashboardView mailApi={mail} />
          </CalendarApiContext.Provider>
        </ResourceDefinitionContextProvider>
      </CoreAdminContext>
    </MemoryRouter>,
  );
};

describe("Cockpit: tasks grouped by urgency", () => {
  it("shows overdue tasks under 'En retard' and today's under 'Aujourd'hui', leaving out later ones", async () => {
    const screen = await renderCockpit({
      tasks: [
        task(1, "Relancer Dupont", yesterday),
        task(2, "Appeler Martin", todayMorning),
        task(3, "Préparer devis", tomorrow),
      ],
    });

    const overdue = screen.getByRole("region", { name: "En retard (1)" });
    await expect.element(overdue).toBeVisible();
    await expect
      .element(overdue.getByText("Relancer Dupont"))
      .toBeInTheDocument();
    const today = screen.getByRole("region", { name: "Aujourd'hui (1)" });
    await expect.element(today.getByText("Appeler Martin")).toBeInTheDocument();
    await expect
      .element(screen.getByText("Préparer devis"))
      .not.toBeInTheDocument();
  });

  it("gives each task the four actions Fait, Reporter +1 j, Reporter +1 sem and Ouvrir", async () => {
    const screen = await renderCockpit({
      tasks: [task(1, "Relancer Dupont", yesterday)],
    });

    await expect
      .element(screen.getByRole("button", { name: "Fait : Relancer Dupont" }))
      .toBeVisible();
    await expect
      .element(
        screen.getByRole("button", {
          name: "Reporter +1 j : Relancer Dupont",
        }),
      )
      .toBeVisible();
    await expect
      .element(
        screen.getByRole("button", {
          name: "Reporter +1 sem : Relancer Dupont",
        }),
      )
      .toBeVisible();
    await expect
      .element(screen.getByRole("link", { name: "Ouvrir : Relancer Dupont" }))
      .toHaveAttribute("href", "/contacts/1/show");
  });
});

describe("Cockpit: actions update the task and its place in the list", () => {
  it("removes a task from the list when Fait is pressed and announces it", async () => {
    const screen = await renderCockpit({
      tasks: [task(1, "Relancer Dupont", yesterday)],
    });
    await expect
      .element(screen.getByRole("button", { name: "Fait : Relancer Dupont" }))
      .toBeVisible();

    await screen
      .getByRole("button", { name: "Fait : Relancer Dupont" })
      .click();

    await expect
      .element(screen.getByText("Relancer Dupont"))
      .not.toBeInTheDocument();
    await expect
      .element(screen.getByRole("status"))
      .toHaveTextContent("Tâche marquée faite : Relancer Dupont.");
  });

  it("moves an overdue task out of 'En retard' when Reporter +1 j is pressed", async () => {
    const screen = await renderCockpit({
      tasks: [task(1, "Relancer Dupont", threeDaysAgo)],
    });
    await expect
      .element(screen.getByRole("region", { name: "En retard (1)" }))
      .toBeVisible();

    await screen
      .getByRole("button", { name: "Reporter +1 j : Relancer Dupont" })
      .click();

    await expect
      .element(screen.getByRole("region", { name: "En retard (1)" }))
      .not.toBeInTheDocument();
    await expect
      .element(screen.getByText(/Tâche reportée au/))
      .toBeInTheDocument();
  });

  it("moves an overdue task out of 'En retard' when Reporter +1 sem is pressed", async () => {
    const screen = await renderCockpit({
      tasks: [task(1, "Relancer Dupont", threeDaysAgo)],
    });
    await expect
      .element(screen.getByRole("region", { name: "En retard (1)" }))
      .toBeVisible();

    await screen
      .getByRole("button", { name: "Reporter +1 sem : Relancer Dupont" })
      .click();

    await expect
      .element(screen.getByRole("region", { name: "En retard (1)" }))
      .not.toBeInTheDocument();
  });
});

describe("Cockpit: other things to do today", () => {
  it("shows today's appointment count and the unread mail to handle, each linking to its screen", async () => {
    const screen = await renderCockpit({
      events: [eventOfToday, eventTomorrow],
      mailboxes: [inbox],
      tasks: [task(1, "Relancer Dupont", yesterday)],
    });

    await expect
      .element(screen.getByRole("link", { name: /Rendez-vous aujourd'hui/ }))
      .toHaveAttribute("href", `/calendar?date=${todayKey}`);
    await expect
      .element(
        screen
          .getByRole("link", { name: /Rendez-vous aujourd'hui/ })
          .getByText("1", { exact: true }),
      )
      .toBeInTheDocument();
    await expect
      .element(screen.getByRole("link", { name: /Mails à traiter/ }))
      .toHaveAttribute("href", "/mail");
    await expect
      .element(
        screen
          .getByRole("link", { name: /Mails à traiter/ })
          .getByText("3", { exact: true }),
      )
      .toBeInTheDocument();
  });
});

describe("Cockpit: nothing due", () => {
  it("shows one calm sentence and one action when no task is late or due today", async () => {
    const screen = await renderCockpit({
      tasks: [task(1, "Préparer devis", tomorrow)],
      events: [eventOfToday],
    });

    await expect
      .element(screen.getByText("Rien d'urgent pour l'instant."))
      .toBeVisible();
    await expect
      .element(screen.getByRole("link", { name: "Voir toutes les tâches" }))
      .toHaveAttribute("href", "/tasks");
  });
});

describe("Cockpit: deals needing action", () => {
  it("lists open deals whose closing date is past or missing, one click from the deal, and leaves closed ones out", async () => {
    const deal = (
      id: number,
      name: string,
      stage: string,
      date: string | null,
    ) => ({
      id,
      name,
      stage,
      expected_closing_date: date,
      archived_at: null,
    });
    const screen = await renderCockpit({
      deals: [
        deal(1, "Contrat Alpha", "opportunity", threeDaysAgo),
        deal(2, "Devis Beta", "lead", null),
        deal(3, "Vieille affaire", "lost", null),
      ],
    });
    await expect
      .element(screen.getByRole("region", { name: "Affaires à relancer (2)" }))
      .toBeVisible();
    await expect
      .element(screen.getByRole("link", { name: "Ouvrir : Contrat Alpha" }))
      .toHaveAttribute("href", "/deals/1/show");
    await expect
      .element(screen.getByText("Sans date de clôture"))
      .toBeVisible();
    await expect
      .element(screen.getByText("Vieille affaire"))
      .not.toBeInTheDocument();
  });
});

describe("Cockpit: one load per resource", () => {
  it("asks the server for a small page of tasks due today or earlier, and their contacts once", async () => {
    const onRequest = vi.fn<NonNullable<Options["onRequest"]>>();
    const screen = await renderCockpit({
      tasks: [
        task(1, "Relancer Dupont", yesterday),
        task(2, "Appeler", todayMorning),
      ],
      onRequest,
    });
    await expect
      .element(screen.getByRole("region", { name: "En retard (1)" }))
      .toBeVisible();

    const calls = onRequest.mock.calls;
    const taskLists = calls.filter(
      ([method, resource]) => method === "getList" && resource === "tasks",
    );
    // the list itself, plus two one-row probes: the true overdue total, and quiet day vs empty account
    expect(taskLists).toHaveLength(3);
    const [, , list] = taskLists.find(
      ([, , p]) => p?.pagination?.perPage !== 1,
    )!;
    expect(list?.pagination?.perPage).toBeLessThanOrEqual(50);
    expect(list?.filter).toHaveProperty("due_date@lt");
    expect(
      calls.filter(
        ([method, resource]) => method === "getMany" && resource === "contacts",
      ),
    ).toHaveLength(1);
  });

  it("asks the server only for open deals with a past or missing closing date, in small pages", async () => {
    const onRequest = vi.fn<NonNullable<Options["onRequest"]>>();
    await renderCockpit({ onRequest });

    const dealLists = onRequest.mock.calls.filter(
      ([method, resource]) => method === "getList" && resource === "deals",
    );
    const filters = dealLists.map(([, , p]) => p?.filter ?? {});
    expect(dealLists.length).toBeGreaterThanOrEqual(2);
    expect(filters.some((f) => "expected_closing_date@lt" in f)).toBe(true);
    expect(filters.some((f) => "expected_closing_date@is" in f)).toBe(true);
    for (const f of filters) {
      expect(f).toHaveProperty("stage@nin");
      expect(f).toHaveProperty("archived_at@is");
    }
    for (const [, , p] of dealLists) {
      expect(p?.pagination?.perPage).toBeLessThanOrEqual(20);
    }
  });

  it("shows the real counts and a 'Voir tout' link when more tasks and deals exist than the lists hold", async () => {
    const overdueTasks = Array.from({ length: 60 }, (_, i) =>
      task(i + 1, `Tâche ${i + 1}`, yesterday),
    );
    const lateDeals = Array.from({ length: 8 }, (_, i) => ({
      id: i + 1,
      name: `Affaire ${i + 1}`,
      stage: "opportunity",
      archived_at: null,
      expected_closing_date: threeDaysAgo,
    }));
    const screen = await renderCockpit({
      tasks: overdueTasks,
      deals: lateDeals,
    });

    const overdue = screen.getByRole("region", { name: "En retard (60)" });
    await expect.element(overdue).toBeVisible();
    await expect
      .element(overdue.getByRole("link", { name: "Voir tout" }))
      .toHaveAttribute("href", "/tasks");
    const deals = screen.getByRole("region", {
      name: "Affaires à relancer (8)",
    });
    await expect
      .element(deals.getByRole("link", { name: "Voir tout" }))
      .toHaveAttribute("href", "/deals");
  });

  it("counts deals to act on from the server totals when they exceed the page loaded", async () => {
    const deal = (id: number, closing: string | null) => ({
      id,
      name: `Affaire ${id}`,
      stage: "opportunity",
      archived_at: null,
      expected_closing_date: closing,
    });
    // 25 overdue (more than one page of 20) + 3 undated: the true count is 28.
    const deals = [
      ...Array.from({ length: 25 }, (_, i) => deal(i + 1, threeDaysAgo)),
      ...Array.from({ length: 3 }, (_, i) => deal(100 + i, null)),
    ];
    const screen = await renderCockpit({ deals });

    await expect
      .element(screen.getByRole("region", { name: "Affaires à relancer (28)" }))
      .toBeVisible();
  });
});
