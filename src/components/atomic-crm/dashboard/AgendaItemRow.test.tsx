import { CoreAdminContext } from "ra-core";
import fakeDataProvider from "ra-data-fakerest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { i18nProvider } from "../providers/commons/i18nProvider";
import { AgendaItemRow } from "./AgendaItemRow";
import type { AgendaCompany, AgendaContact, AgendaItem } from "./agendaItems";

const item: AgendaItem = {
  key: "event:1",
  kind: "event",
  title: "Visite chantier",
  time: "09:30",
  sortMs: 1,
  contactId: 1,
  location: null,
};

const contact: AgendaContact = {
  id: 1,
  first_name: "Alice",
  last_name: "Martin",
  company_id: 1,
  phone_jsonb: [{ number: "06 12 34 56 78", type: "Work" }],
};

const company: AgendaCompany = {
  id: 1,
  name: "Acme",
  address: "12 rue de la Paix",
  zipcode: "75002",
  city: "Paris",
  country: "France",
};

const directionsHref = (destination: string) =>
  "https://www.google.com/maps/dir/?api=1&destination=" +
  encodeURIComponent(destination);

const renderRow = (props: {
  item: AgendaItem;
  contact?: AgendaContact;
  company?: AgendaCompany;
}) =>
  render(
    <CoreAdminContext
      dataProvider={fakeDataProvider({})}
      i18nProvider={i18nProvider}
    >
      <ul>
        <AgendaItemRow {...props} />
      </ul>
    </CoreAdminContext>,
  );

const menuButton = () => page.getByRole("button", { name: /Plus d'actions/ });

describe("AgendaItemRow", () => {
  beforeEach(async () => {
    await page.viewport(375, 667);
  });

  it("shows the time, the title, the contact and company names", async () => {
    await renderRow({ item, contact, company });

    await expect.element(page.getByText("09:30")).toBeVisible();
    await expect.element(page.getByText("Visite chantier")).toBeVisible();
    await expect.element(page.getByText(/Alice Martin/)).toBeVisible();
    await expect.element(page.getByText(/Acme/)).toBeVisible();
  });

  it("builds the directions link from the company address", async () => {
    await renderRow({ item, contact, company });

    await userEvent.click(menuButton());

    const link = page.getByRole("menuitem", { name: "Itinéraire" });
    await expect.element(link).toBeVisible();
    expect(link.element().getAttribute("href")).toBe(
      directionsHref("12 rue de la Paix, 75002 Paris, France"),
    );
  });

  it("prefers the item's own location over the company address", async () => {
    await renderRow({
      item: { ...item, location: "5 avenue Foch, Lyon" },
      contact,
      company,
    });

    await userEvent.click(menuButton());

    const link = page.getByRole("menuitem", { name: "Itinéraire" });
    await expect.element(link).toBeVisible();
    expect(link.element().getAttribute("href")).toBe(
      directionsHref("5 avenue Foch, Lyon"),
    );
  });

  it("stays listed with a call action and no directions when there is a phone but no address", async () => {
    await renderRow({ item, contact });

    await expect.element(page.getByText("Visite chantier")).toBeVisible();
    await userEvent.click(menuButton());

    const call = page.getByRole("menuitem", { name: "Appeler" });
    await expect.element(call).toBeVisible();
    expect(call.element().getAttribute("href")).toBe("tel:0612345678");
    expect(
      page.getByRole("menuitem", { name: "Itinéraire" }).elements(),
    ).toHaveLength(0);
  });

  it("shows the title without an actions menu when there is no address and no phone", async () => {
    await renderRow({ item });

    await expect.element(page.getByText("Visite chantier")).toBeVisible();
    expect(menuButton().elements()).toHaveLength(0);
  });

  it("opens the menu from the keyboard", async () => {
    await renderRow({ item, contact, company });

    menuButton().element().focus();
    await userEvent.keyboard("{Enter}");

    await expect
      .element(page.getByRole("menuitem", { name: "Itinéraire" }))
      .toBeVisible();
    await expect
      .element(page.getByRole("menuitem", { name: "Appeler" }))
      .toBeVisible();
  });

  it("gives the menu button and the menu items touch targets of at least 44 px", async () => {
    await renderRow({ item, contact, company });

    const buttonRect = menuButton().element().getBoundingClientRect();
    expect(buttonRect.width).toBeGreaterThanOrEqual(44);
    expect(buttonRect.height).toBeGreaterThanOrEqual(44);

    await userEvent.click(menuButton());
    await expect
      .element(page.getByRole("menuitem", { name: "Appeler" }))
      .toBeVisible();
    const menuItems = page.getByRole("menuitem").elements();
    expect(menuItems.length).toBe(2);
    for (const menuItem of menuItems) {
      // offsetHeight ignores the open animation's scale transform.
      expect((menuItem as HTMLElement).offsetHeight).toBeGreaterThanOrEqual(44);
    }
  });

  describe("long press", () => {
    const LONG_PRESS_MS = 450;
    const row = () => page.getByRole("listitem").element();
    const fire = (type: string, pointerType: string) =>
      row().dispatchEvent(
        new PointerEvent(type, {
          pointerType,
          bubbles: true,
          cancelable: true,
        }),
      );
    // Real timers are restored first so React can commit the state update.
    const menuIsOpen = async () => {
      vi.useRealTimers();
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      );
      return menuButton().element().getAttribute("aria-expanded") === "true";
    };

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it("opens the menu when a touch press is held past the delay", async () => {
      await renderRow({ item, contact, company });

      fire("pointerdown", "touch");
      vi.advanceTimersByTime(LONG_PRESS_MS + 50);
      vi.useRealTimers();

      await expect
        .element(page.getByRole("menuitem", { name: "Appeler" }))
        .toBeVisible();
    });

    it("keeps the menu closed when a touch press is released before the delay", async () => {
      await renderRow({ item, contact, company });

      fire("pointerdown", "touch");
      vi.advanceTimersByTime(LONG_PRESS_MS - 200);
      fire("pointerup", "touch");
      vi.advanceTimersByTime(LONG_PRESS_MS);

      expect(await menuIsOpen()).toBe(false);
    });

    it("does not open the menu on a mouse press-and-hold", async () => {
      await renderRow({ item, contact, company });

      fire("pointerdown", "mouse");
      vi.advanceTimersByTime(LONG_PRESS_MS * 2);

      expect(await menuIsOpen()).toBe(false);
    });

    it("cancels the long press when the finger moves, as when scrolling", async () => {
      await renderRow({ item, contact, company });

      fire("pointerdown", "touch");
      vi.advanceTimersByTime(LONG_PRESS_MS - 200);
      fire("pointermove", "touch");
      vi.advanceTimersByTime(LONG_PRESS_MS);

      expect(await menuIsOpen()).toBe(false);
    });
  });
});
