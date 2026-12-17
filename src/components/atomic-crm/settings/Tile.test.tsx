import { CoreAdminContext } from "ra-core";
import { render } from "vitest-browser-react";

import { testI18nProvider } from "../providers/commons/i18nProvider";
import { RowsSkeleton, TILE_ROW_HEIGHT } from "./Tile";

describe("tile rows loading state", () => {
  it("renders the shared loading state reserving three rows of height", async () => {
    // Arrange / Act
    await render(
      <CoreAdminContext i18nProvider={testI18nProvider}>
        <RowsSkeleton />
      </CoreAdminContext>,
    );

    // Assert
    const root = document.querySelector<HTMLElement>(
      '[data-slot="loading-state"]',
    );
    expect(root).not.toBeNull();
    expect(root?.getAttribute("role")).toBe("status");
    expect(root?.style.height).toBe(`${TILE_ROW_HEIGHT * 3}px`);
  });
});
