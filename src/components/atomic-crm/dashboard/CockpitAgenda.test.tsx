import { CoreAdminContext } from "ra-core";
import fakeDataProvider from "ra-data-fakerest";
import { beforeEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { i18nProvider } from "../providers/commons/i18nProvider";
import type { Contact } from "../types";
import { CockpitAgenda } from "./CockpitAgenda";
import type { AgendaItem } from "./agendaItems";

const items: AgendaItem[] = [
  {
    key: "event:1",
    kind: "event",
    title: "Visite chantier",
    time: "09:30",
    sortMs: 1,
    contactId: 1,
    location: null,
  },
  {
    key: "task:2",
    kind: "task",
    title: "Relancer le devis",
    time: null,
    sortMs: 2,
    contactId: 2,
    location: null,
  },
];

const contacts = [
  {
    id: 1,
    first_name: "Alice",
    last_name: "Martin",
    company_id: 1,
    phone_jsonb: [{ number: "06 12 34 56 78", type: "Work" }],
  },
  { id: 2, first_name: "Bob", last_name: "Durand", company_id: null },
] as unknown as Contact[];

const renderAgenda = (
  agenda: Partial<Parameters<typeof CockpitAgenda>[0]["agenda"]> = {},
  agendaItems: AgendaItem[] = items,
) =>
  render(
    <CoreAdminContext
      dataProvider={fakeDataProvider({
        companies: [
          { id: 1, name: "Acme", address: "12 rue de la Paix", city: "Paris" },
        ],
      })}
      i18nProvider={i18nProvider}
    >
      <CockpitAgenda
        agenda={{
          items: agendaItems,
          isPending: false,
          error: null,
          refetch: () => undefined,
          ...agenda,
        }}
        contacts={contacts}
      />
    </CoreAdminContext>,
  );

describe("CockpitAgenda", () => {
  beforeEach(async () => {
    await page.viewport(375, 667);
  });

  it("lists every item, including the one without address or phone", async () => {
    await renderAgenda();

    await expect.element(page.getByText("Visite chantier")).toBeVisible();
    await expect.element(page.getByText("Relancer le devis")).toBeVisible();
    expect(
      page.getByRole("button", { name: /Plus d'actions/ }).elements(),
    ).toHaveLength(1);
  });

  it("offers directions to the linked company address and a call link", async () => {
    await renderAgenda();

    await userEvent.click(
      page.getByRole("button", { name: /Plus d'actions : Visite chantier/ }),
    );

    const directions = page.getByRole("menuitem", { name: "Itinéraire" });
    await expect.element(directions).toBeVisible();
    expect(directions.element().getAttribute("href")).toBe(
      "https://www.google.com/maps/dir/?api=1&destination=" +
        encodeURIComponent("12 rue de la Paix, Paris"),
    );
    expect(
      page
        .getByRole("menuitem", { name: "Appeler" })
        .element()
        .getAttribute("href"),
    ).toBe("tel:0612345678");
  });

  it("keeps the tasks visible and flags the events part when the calendar fails", async () => {
    const tasksOnly = items.filter((item) => item.kind === "task");
    await renderAgenda({ error: new Error("calendar down") }, tasksOnly);

    await expect.element(page.getByText("Relancer le devis")).toBeVisible();
    await expect
      .element(page.getByText("Impossible de charger les événements du jour"))
      .toBeVisible();
    await expect
      .element(page.getByRole("button", { name: "Réessayer" }))
      .toBeVisible();
  });

  it("retries when the events error action is used", async () => {
    let retries = 0;
    await renderAgenda(
      {
        error: new Error("calendar down"),
        refetch: () => {
          retries += 1;
        },
      },
      items.filter((item) => item.kind === "task"),
    );

    await userEvent.click(page.getByRole("button", { name: "Réessayer" }));

    expect(retries).toBe(1);
  });

  it("shows the full error state when the calendar fails and nothing else is listed", async () => {
    await renderAgenda({ error: new Error("calendar down") }, []);

    await expect
      .element(page.getByText("Impossible de charger les données"))
      .toBeVisible();
    expect(page.getByText("Relancer le devis").elements()).toHaveLength(0);
  });
});
