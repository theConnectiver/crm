import { render } from "vitest-browser-react";
import { page } from "vitest/browser";

import { Select, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SelectField } from "../admin/serverUi";
import { InputBox } from "../system/common";
import { NativeSelect } from "./common";

// Each control the three server screens draw is measured by the element a
// finger lands on (the list or the text box), not by the frame around it.
const controls = () => (
  <form>
    <NativeSelect aria-label="Settings list">
      <option>a</option>
    </NativeSelect>
    <SelectField aria-label="Administration list">
      <option>a</option>
    </SelectField>
    <Select>
      <SelectTrigger
        aria-label="System list"
        className="w-full h-11 md:h-10 data-[size=default]:md:h-10"
      >
        <SelectValue />
      </SelectTrigger>
    </Select>
    <InputBox aria-label="System filter" />
  </form>
);

const names = [
  "Settings list",
  "Administration list",
  "System list",
  "System filter",
];

describe("fields of the settings, administration and system screens", () => {
  it.each([390, 360])(
    "gives every list and text box a touch target of at least 44 px at %i px",
    async (width) => {
      await page.viewport(width, 780);
      const screen = await render(controls());

      for (const name of names) {
        const el = screen.getByLabelText(name).element() as HTMLElement;
        // offsetHeight is the layout size: it ignores any open animation.
        expect(
          el.offsetHeight,
          `${name} at ${width} px`,
        ).toBeGreaterThanOrEqual(44);
      }
    },
  );

  it("keeps the 40 px height on a wide screen", async () => {
    await page.viewport(1440, 900);
    const screen = await render(controls());

    const heights = names.map(
      (name) =>
        (screen.getByLabelText(name).element() as HTMLElement).offsetHeight,
    );
    expect(heights.every((h) => h >= 38 && h <= 40)).toBe(true);
  });
});
