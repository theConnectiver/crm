import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { vi } from "vitest";
import { StoryWrapper } from "@/test/StoryWrapper";
import { MessageList } from "./MessageList";
import { AdvancedSearch } from "../search/AdvancedSearch";
import { NO_FILTERS } from "./filterMessages";

// Audit M02, mail part: check boxes keep their 20 px drawing but their active
// zone is 44 px below 768 px.

const zoneOf = (box: Element) =>
  box.parentElement!.querySelector<HTMLElement>("[data-checkbox-zone]")!;

describe.each([390, 360])("Mail check boxes at %i px", (width) => {
  beforeEach(async () => {
    await page.viewport(width, 780);
  });

  it("gives the list check boxes a 44 px zone that toggles them", async () => {
    const onToggle = vi.fn();
    const onToggleAll = vi.fn();
    await render(
      <StoryWrapper>
        <MessageList
          messages={[
            {
              id: "m1",
              threadId: "t1",
              mailboxIds: { inbox: true },
              keywords: {},
              from: [{ name: "Zoe", email: "zoe@example.test" }],
              subject: "Quote",
              preview: "Hello",
              receivedAt: "2026-11-20T10:00:00Z",
              size: 10,
              hasAttachment: false,
            },
          ]}
          selected={new Set()}
          onToggle={onToggle}
          onToggleAll={onToggleAll}
        />
      </StoryWrapper>,
    );
    const boxes = page.getByRole("checkbox");
    await vi.waitFor(() => expect(boxes.elements()).toHaveLength(2));
    for (const box of boxes.elements()) {
      const zone = zoneOf(box).getBoundingClientRect();
      expect(zone.width).toBeGreaterThanOrEqual(44);
      expect(zone.height).toBeGreaterThanOrEqual(44);
      expect(box.getBoundingClientRect().width).toBeLessThan(24);
    }
    zoneOf(boxes.elements()[1]).click();
    expect(onToggle).toHaveBeenCalledWith("m1");
    zoneOf(boxes.elements()[0]).click();
    expect(onToggleAll).toHaveBeenCalledWith(true);
  });

  it("gives the attachment filter check box a 44 px zone", async () => {
    await render(
      <StoryWrapper>
        <AdvancedSearch filters={NO_FILTERS} onChange={() => {}} />
      </StoryWrapper>,
    );
    const box = page.getByRole("checkbox", { name: "With an attachment" });
    await expect.element(box).toBeVisible();
    const zone = zoneOf(box.element()).getBoundingClientRect();
    expect(zone.width).toBeGreaterThanOrEqual(44);
    expect(zone.height).toBeGreaterThanOrEqual(44);
  });
});
