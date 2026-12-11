import { I18nContextProvider } from "ra-core";
import { render } from "vitest-browser-react";
import { page, userEvent } from "vitest/browser";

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
    expect(await widthOf()).toBe(380);

    await userEvent.dragAndDrop(handle, handle, {
      sourcePosition: { x: 4, y: 20 },
      targetPosition: { x: 104, y: 20 },
    });

    expect(await widthOf()).toBeGreaterThan(440);
    expect(readWidths(storageKey("u1")).list).toBeGreaterThan(440);

    await handle.dblClick();

    expect(await widthOf()).toBe(380);
    expect(readWidths(storageKey("u1")).list).toBe(380);
  });
});
