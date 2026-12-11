import { I18nContextProvider } from "ra-core";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";

import { testI18nProvider } from "../../providers/commons/i18nProvider";
import { PaneSplitter } from "./PaneSplitter";
import { readWidths, storageKey } from "./paneWidths";
import { usePaneWidths } from "./usePaneWidths";

const Harness = () => {
  const panes = usePaneWidths("u1");
  return (
    <I18nContextProvider value={testI18nProvider}>
      <div className="flex h-40 w-[900px]">
        <div data-testid="list" style={{ width: panes.widths.list }} />
        <PaneSplitter
          label="Resize the message list"
          width={panes.widths.list}
          onResize={(w) => panes.resize("list", w)}
          onReset={() => panes.reset("list")}
        />
      </div>
    </I18nContextProvider>
  );
};

const widthOf = async () =>
  Math.round(
    (await page.getByTestId("list").element()).getBoundingClientRect().width,
  );

describe("pane splitter", () => {
  beforeEach(() => window.localStorage.clear());

  it("widens the pane by dragging, remembers it, and resets on double click", async () => {
    await render(<Harness />);
    const handle = page.getByRole("separator", {
      name: "Resize the message list",
    });
    expect(await widthOf()).toBe(340);

    // A pointer drag of 100 px to the right.
    const el = await handle.element();
    const at = (type: string, x: number, target: EventTarget) =>
      target.dispatchEvent(
        new PointerEvent(type, { clientX: x, button: 0, bubbles: true }),
      );
    at("pointerdown", 400, el);
    at("pointermove", 540, document);
    at("pointerup", 540, document);

    await expect.poll(widthOf).toBeGreaterThan(440);
    expect(readWidths(storageKey("u1")).list).toBeGreaterThan(440);

    await handle.dblClick();

    await expect.poll(widthOf).toBe(340);
    expect(readWidths(storageKey("u1")).list).toBe(340);
  });
});
