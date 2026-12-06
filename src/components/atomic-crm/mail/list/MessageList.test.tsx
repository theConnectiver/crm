import { render } from "vitest-browser-react";
import { page, userEvent } from "vitest/browser";
import { vi } from "vitest";
import { StoryWrapper } from "@/test/StoryWrapper";
import type { MailMessage } from "../mailbox-switch/mailApi";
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

// UI-37: avatar, dates, hover check box, subject never underlined on hover.

const mail = (id: string, over: Partial<MailMessage> = {}): MailMessage => ({
  id,
  threadId: null,
  mailboxIds: { inbox: true },
  keywords: {},
  from: [{ name: "Zoe Lang", email: "zoe@example.test" }],
  subject: "Quote",
  preview: "Hello",
  receivedAt: "2026-03-04T12:00:00Z",
  size: 10,
  hasAttachment: false,
  ...over,
});

const list = (
  messages: MailMessage[],
  props: Partial<React.ComponentProps<typeof MessageList>> = {},
) => (
  <StoryWrapper>
    <MessageList
      messages={messages}
      selected={new Set()}
      onToggle={() => {}}
      onToggleAll={() => {}}
      {...props}
    />
  </StoryWrapper>
);

// The label that wraps a row check box: its opacity tells whether it shows.
const boxOpacity = (name: string) =>
  getComputedStyle(
    page.getByRole("checkbox", { name }).element().closest("label")!,
  ).opacity;

describe("Mail list rows on a wide screen", () => {
  beforeEach(async () => {
    vi.useFakeTimers({
      toFake: ["Date"],
      now: new Date("2026-06-15T12:00:00Z"),
    });
    await page.viewport(1280, 780);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows the sender's initials and writes the year only for an earlier year", async () => {
    await render(
      list([
        mail("a", { subject: "Today", receivedAt: "2026-06-15T12:00:00Z" }),
        mail("b", { subject: "This year", receivedAt: "2026-03-04T12:00:00Z" }),
        mail("c", { subject: "Last year", receivedAt: "2025-12-24T12:00:00Z" }),
      ]),
    );

    await expect
      .element(page.getByText("Mar 4", { exact: true }))
      .toBeVisible();
    await expect
      .element(page.getByText("Dec 24, 2025", { exact: true }))
      .toBeVisible();
    await expect.element(page.getByText(/^\d{2}:\d{2}/)).toBeVisible();
    expect(
      page
        .getByText("ZL", { exact: true })
        .elements()
        .filter((el) => (el as HTMLElement).checkVisibility()),
    ).toHaveLength(3);
  });

  it("hides the check box until the row is hovered", async () => {
    await render(
      list([
        mail("m1", { subject: "Quote" }),
        mail("m2", { subject: "Invoice" }),
      ]),
    );
    await userEvent.hover(page.getByRole("checkbox", { name: /^Select all/ }));
    expect(boxOpacity("Select message Quote")).toBe("0");

    await userEvent.hover(page.getByRole("listitem").first());

    await vi.waitFor(() =>
      expect(boxOpacity("Select message Quote")).toBe("1"),
    );
    expect(boxOpacity("Select message Invoice")).toBe("0");
  });

  it("shows one focus outline around the check box when reached with the keyboard (UI-37)", async () => {
    await render(list([mail("m1", { subject: "Quote" })]));
    const checkbox = page.getByRole("checkbox", {
      name: "Select message Quote",
    });

    for (let press = 0; press < 5; press++) {
      await userEvent.tab();
      if (document.activeElement === checkbox.element()) break;
    }

    await expect.element(checkbox).toHaveFocus();
    expect(
      getComputedStyle(checkbox.element().closest("label")!).outlineWidth,
    ).toBe("2px");
  });

  it("shows every check box once a message is selected", async () => {
    await render(
      list(
        [mail("m1", { subject: "Quote" }), mail("m2", { subject: "Invoice" })],
        { selected: new Set(["m1"]) },
      ),
    );
    await userEvent.hover(page.getByRole("checkbox", { name: /^Select all/ }));

    expect(boxOpacity("Select message Quote")).toBe("1");
    expect(boxOpacity("Select message Invoice")).toBe("1");
  });

  it("never underlines the subject on hover, even for the open message", async () => {
    await render(
      list([mail("m1", { subject: "Quote" })], {
        openId: "m1",
        onOpen: () => {},
      }),
    );
    const subject = page.getByRole("button", { name: "Quote" });

    await userEvent.hover(subject);

    expect(getComputedStyle(subject.element()).textDecorationLine).toBe("none");
  });
});

describe.each([390, 360])("Mail list rows at %i px", (width) => {
  beforeEach(async () => {
    await page.viewport(width, 780);
  });

  it("always shows the check boxes, each in a 44 px label, with no sideways scroll", async () => {
    await render(
      list([
        mail("m1", { subject: "Quote" }),
        mail("m2", { subject: "Invoice" }),
      ]),
    );

    for (const name of ["Select message Quote", "Select message Invoice"]) {
      await expect.element(page.getByRole("checkbox", { name })).toBeVisible();
      expect(boxOpacity(name)).toBe("1");
      const label = page
        .getByRole("checkbox", { name })
        .element()
        .closest("label")!
        .getBoundingClientRect();
      expect(label.width).toBeGreaterThanOrEqual(44);
      expect(label.height).toBeGreaterThanOrEqual(44);
    }
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
  });
});
