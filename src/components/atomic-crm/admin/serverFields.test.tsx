import { render } from "vitest-browser-react";
import { userEvent } from "vitest/browser";
import { SelectField, TextAreaField, TextField } from "./serverUi";

// UA 3: one focus outline, carried by the container (:focus-within), none on
// the native control inside it.
const noOutline = (el: HTMLElement) => {
  const style = getComputedStyle(el);
  return style.outlineStyle === "none" || style.outlineWidth === "0px";
};

describe("fields of the Serveur screen", () => {
  it.each([
    ["text field", <TextField key="t" aria-label="Nom" />, "input"],
    ["text area", <TextAreaField key="a" aria-label="Membres" />, "textarea"],
    [
      "select",
      <SelectField key="s" aria-label="Domaine">
        <option>cosmohpi.com</option>
      </SelectField>,
      "select",
    ],
  ])(
    "%s draws the outline on its container, not on the control",
    async (_, node, tag) => {
      const screen = await render(node);
      const container = screen.container.querySelector<HTMLElement>(
        '[data-slot="input-group"]',
      )!;
      const control = screen.container.querySelector<HTMLElement>(tag)!;

      expect(getComputedStyle(container).outlineWidth).toBe("0px");
      await userEvent.click(control);

      expect(document.activeElement).toBe(control);
      const style = getComputedStyle(container);
      expect(style.outlineWidth).toBe("2px");
      expect(style.outlineStyle).toBe("solid");
      expect(noOutline(control)).toBe(true);
    },
  );
});
