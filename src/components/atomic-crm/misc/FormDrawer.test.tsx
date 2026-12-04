import { describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import type { ReactNode } from "react";
import { render } from "vitest-browser-react";
import { CoreAdminContext } from "ra-core";
import { FormDrawer } from "./FormDrawer";

const renderDrawer = (fields?: ReactNode) =>
  render(
    <CoreAdminContext>
      <FormDrawer open onOpenChange={() => {}}>
        {fields ?? (
          <>
            <input aria-label="Nom" />
            <input aria-label="Prénom" />
          </>
        )}
      </FormDrawer>
    </CoreAdminContext>,
  );

describe("FormDrawer", () => {
  it("focuses the first field on open and not the close icon", async () => {
    const screen = await renderDrawer();

    await expect.element(screen.getByLabelText("Nom")).toHaveFocus();
  });

  it("is a side sheet of at most 560 px anchored right on desktop", async () => {
    const screen = await renderDrawer();

    const popup = screen
      .getByLabelText("Nom")
      .element()
      .closest("[data-slot=drawer-popup]") as HTMLElement;
    await expect
      .poll(() => popup.getBoundingClientRect().width)
      .toBeLessThanOrEqual(560);
    expect(Math.round(popup.getBoundingClientRect().right)).toBe(
      window.innerWidth,
    );
  });

  it("focuses the field marked data-autofocus before the first input", async () => {
    const screen = await renderDrawer(
      <>
        <input aria-label="Nom" />
        <input aria-label="Prénom" data-autofocus />
      </>,
    );

    await expect.element(screen.getByLabelText("Prénom")).toHaveFocus();
  });

  it("skips checkboxes, radios and disabled inputs for the first focus", async () => {
    const screen = await renderDrawer(
      <>
        <input type="checkbox" aria-label="Actif" />
        <input type="radio" aria-label="Choix" />
        <input aria-label="Verrouillé" disabled />
        <input aria-label="Nom" />
      </>,
    );

    await expect.element(screen.getByLabelText("Nom")).toHaveFocus();
  });

  it("is a bottom sheet anchored to the bottom edge on a phone, first field focused", async () => {
    await page.viewport(390, 844);
    const screen = await renderDrawer();

    await expect.element(screen.getByLabelText("Nom")).toHaveFocus();
    const popup = screen
      .getByLabelText("Nom")
      .element()
      .closest("[data-slot=drawer-popup]") as HTMLElement;
    await expect
      .poll(() => Math.round(popup.getBoundingClientRect().bottom))
      .toBe(844);
    expect(Math.round(popup.getBoundingClientRect().width)).toBe(390);
    await page.viewport(1280, 800);
  });
});
