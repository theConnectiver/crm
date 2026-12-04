import { describe, expect, it } from "vitest";
import { render } from "vitest-browser-react";
import { CoreAdminContext } from "ra-core";
import { FormDrawer } from "./FormDrawer";

const renderDrawer = () =>
  render(
    <CoreAdminContext>
      <FormDrawer open onOpenChange={() => {}}>
        <input aria-label="Nom" />
        <input aria-label="Prénom" />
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
});
