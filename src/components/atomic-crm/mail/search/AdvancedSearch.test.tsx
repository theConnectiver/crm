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

  it("reads days as Europe/Paris days, winter time", () => {
    const q = filtersToQuery({
      ...NO_FILTERS,
      after: "2026-01-10",
      before: "2026-01-31",
    });
    expect(q.after).toBe("2026-01-09T23:00:00Z");
    expect(q.before).toBe("2026-01-31T23:00:00Z");
  });

  it("reads days as Europe/Paris days, summer time", () => {
    const q = filtersToQuery({
      ...NO_FILTERS,
      after: "2026-07-01",
      before: "2026-07-31",
    });
    expect(q.after).toBe("2026-06-30T22:00:00Z");
    expect(q.before).toBe("2026-07-31T22:00:00Z");
  });

  it("is correct across the DST changes", () => {
    const q = filtersToQuery({
      ...NO_FILTERS,
      after: "2026-03-29",
      before: "2026-10-25",
    });
    expect(q.after).toBe("2026-03-28T23:00:00Z");
    expect(q.before).toBe("2026-10-25T23:00:00Z");
  });

  it("puts a mail at 00:30 Paris on the 1st inside 'from the 1st' and outside 'until the 31st'", () => {
    const mail = Date.parse("2026-01-01T00:30:00+01:00");
    const from1st = filtersToQuery({ ...NO_FILTERS, after: "2026-01-01" });
    const until31st = filtersToQuery({ ...NO_FILTERS, before: "2025-12-31" });
    expect(mail >= Date.parse(from1st.after!)).toBe(true);
    expect(mail < Date.parse(until31st.before!)).toBe(false);
  });

  it("sends unread, from and subject, trimmed", () => {
    const q = filtersToQuery({
      ...NO_FILTERS,
      unreadOnly: true,
      from: "  hopper ",
      subject: " invoice  ",
    });
    expect(q).toMatchObject({
      unread: true,
      from: "hopper",
      subject: "invoice",
    });
    expect(q.starred).toBeUndefined();
  });

  it("sends a blank from or subject as nothing", () => {
    const q = filtersToQuery({ ...NO_FILTERS, from: "   ", subject: " " });
    expect(q.from).toBeUndefined();
    expect(q.subject).toBeUndefined();
  });

  it("combines every filter", () => {
    const q = filtersToQuery({
      unreadOnly: true,
      from: "grace",
      subject: "quote",
      withAttachment: true,
      starred: true,
      after: "2026-07-01",
      before: "2026-07-02",
    });
    expect(q).toEqual({
      unread: true,
      from: "grace",
      subject: "quote",
      hasAttachment: true,
      starred: true,
      after: "2026-06-30T22:00:00Z",
      before: "2026-07-02T22:00:00Z",
    });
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
