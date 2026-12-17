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

const renderAgenda = () =>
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
          items,
          isPending: false,
          error: null,
          refetch: () => undefined,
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
});
