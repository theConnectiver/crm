import { useState } from "react";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { vi } from "vitest";
import { StoryWrapper } from "@/test/StoryWrapper";
import type { HttpClient } from "../../providers/http/httpClient";
import { filtersToQuery, NO_FILTERS } from "../list/filterMessages";
import { createMailApi } from "../mailbox-switch/mailApi";
import { AdvancedSearch } from "./AdvancedSearch";

describe("filtersToQuery", () => {
  it("sends nothing when no filter is active", () => {
    const q = filtersToQuery(NO_FILTERS);
    expect(Object.values(q).every((v) => v === undefined)).toBe(true);
  });

  it("turns the last day into the start of the next UTC day", () => {
    const q = filtersToQuery({
      ...NO_FILTERS,
      after: "2026-01-10",
      before: "2026-01-31",
    });
    expect(q.after).toBe("2026-01-10T00:00:00Z");
    expect(q.before).toBe("2026-02-01T00:00:00Z");
  });
});

describe("AdvancedSearch", () => {
  it("sends the chosen filters to the server, not only to the loaded page", async () => {
    // Arrange
    const request = vi.fn(async () => ({
      data: { total: 0, position: 0, items: [] },
      headers: new Headers(),
    }));
    const api = createMailApi({ request } as unknown as HttpClient);
    const Harness = () => {
      const [filters, setFilters] = useState(NO_FILTERS);
      return (
        <AdvancedSearch
          filters={filters}
          onChange={(next) => {
            setFilters(next);
            void api.listMessages("acc", { ...filtersToQuery(next) });
          }}
        />
      );
    };
    await render(
      <StoryWrapper>
        <Harness />
      </StoryWrapper>,
    );

    // Act
    await page.getByText("With an attachment").click();
    await page.getByText("Starred").click();

    // Assert
    const paths = request.mock.calls.map((c) => (c as unknown[])[0] as string);
    expect(paths.at(-1)).toContain("hasAttachment=true");
    expect(paths.at(-1)).toContain("starred=true");
    expect(paths[0]).not.toContain("starred");
  });
});
