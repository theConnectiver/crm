import { CoreAdminContext, ResourceDefinitionContextProvider } from "ra-core";
import fakeDataProvider from "ra-data-fakerest";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";

import { i18nProvider } from "../providers/commons/i18nProvider";
import { NAV_ITEMS } from "../layout/navModel";
import { Dashboard } from "./Dashboard";

const dueSoon = new Date(Date.now() + 3600_000).toISOString();

// With `routed`, contacts have a page, so that a reference to one is a link, as
// in the application.
const renderHome = (
  tasks: object[] = [],
  activity: object[] = [],
  routed = false,
) =>
  render(
    <MemoryRouter>
      <CoreAdminContext
        dataProvider={fakeDataProvider({
          tasks,
          contacts: [{ id: 1, first_name: "Alice", last_name: "Martin" }],
          users: [
            { id: 1, email: "me@example.test", role: "user" },
            { id: 2, email: "bob@example.test", role: "user" },
          ],
          activity_log: activity,
        })}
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
          <Dashboard />
        </ResourceDefinitionContextProvider>
      </CoreAdminContext>
    </MemoryRouter>,
  );

describe("Home page", () => {
  it("has no installation assistant and speaks the shell language", async () => {
    const screen = await renderHome();

    await expect
      .element(screen.getByRole("heading", { name: "Accueil", level: 1 }))
      .toBeVisible();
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

  it("links every shortcut to a route of the shell", async () => {
    const screen = await renderHome();

    const links = screen
      .getByTestId("home-shortcuts")
      .element()
      .querySelectorAll("a");
    const paths = NAV_ITEMS.map((entry) => entry.to);
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) {
      expect(paths).toContain(link.getAttribute("href"));
    }
  });

  it("shows the user's real tasks, not placeholders", async () => {
    const screen = await renderHome([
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
    ]);

    await expect.element(screen.getByText(/Rappeler Alice/)).toBeVisible();
  });

  it("lists only the signed-in user's tasks as next tasks", async () => {
    const screen = await renderHome([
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
    ]);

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
    const screen = await renderHome(
      [],
      [
        {
          id: 1,
          type: "contact.created",
          date: dueSoon,
          company_id: 1,
          sales_id: 1,
          contact: { id: 1, first_name: "Alice", last_name: "Martin" },
        },
      ],
    );

    await expect
      .element(screen.getByRole("heading", { name: "Dernière activité" }))
      .toBeVisible();
    await expect
      .element(screen.getByText("Aucune activité récente."))
      .not.toBeInTheDocument();
  });

  it("shows the name of a shortcut on a long press on a touch screen", async () => {
    const screen = await renderHome();
    const link = screen.getByRole("link", { name: "Agenda" }).element();
    const touch = (type: string) =>
      link.dispatchEvent(
        new PointerEvent(type, { pointerType: "touch", bubbles: true }),
      );

    touch("pointerdown");

    await expect
      .poll(
        () =>
          document.querySelector("[data-slot=tooltip-content]")?.textContent,
      )
      .toBe("Agenda");
    touch("pointerup");
  });

  it("shows keyboard focus on the shortcut link, never on the shortcuts container", async () => {
    const screen = await renderHome();

    (
      screen.getByRole("link", { name: "Agenda" }).element() as HTMLElement
    ).focus();

    const container = screen.getByTestId("home-shortcuts").element();
    const link = screen.getByRole("link", { name: "Agenda" }).element();
    expect(getComputedStyle(container).outlineStyle).toBe("none");
    expect(getComputedStyle(link).outlineWidth).toBe("2px");
  });

  it("gives every link of the start page a 44 px touch target on a phone", async () => {
    await page.viewport(390, 844);
    const screen = await renderHome(
      [
        {
          id: 1,
          text: "Rappeler Alice",
          due_date: dueSoon,
          done_date: null,
          contact_id: 1,
          owner_id: 1,
        },
      ],
      [
        {
          id: 1,
          type: "company.created",
          date: dueSoon,
          sales_id: 2,
          company: { id: 7, name: "Boulangerie Martin" },
        },
      ],
    );

    await expect
      .element(screen.getByRole("link", { name: "Boulangerie Martin" }))
      .toBeVisible();
    const links = Array.from(
      document.querySelectorAll<HTMLElement>("a"),
    ).filter((link) => link.getClientRects().length > 0);
    const small = links
      .filter((link) => link.getBoundingClientRect().height < 44)
      .map((link) => link.textContent);
    expect(links.length).toBeGreaterThan(8);
    expect(small).toEqual([]);
    await page.viewport(1440, 900);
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
    const screen = await renderHome([], noteActivity, true);
    await expect.element(screen.getByText(/Appel de 20 minutes/)).toBeVisible();
    await expect
      .poll(() => document.querySelector("[data-slot=avatar]"))
      .not.toBeNull();
    // the name next to it is the link to the same contact
    await expect
      .element(screen.getByRole("link", { name: "Alice Martin" }))
      .toBeVisible();

    expect(document.querySelector("a [data-slot=avatar]")).toBeNull();
    await page.viewport(1440, 900);
  });

  it("writes the initials at 12 px, never below 11.5 px", async () => {
    await page.viewport(390, 844);
    const screen = await renderHome([], noteActivity);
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
    await page.viewport(1440, 900);
  });
});
