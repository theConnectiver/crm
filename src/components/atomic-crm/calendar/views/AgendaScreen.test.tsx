import { render } from "vitest-browser-react";
import { page, userEvent } from "vitest/browser";
import { vi } from "vitest";
import { i18nProvider as frenchProvider } from "@/components/atomic-crm/providers/commons/i18nProvider";
import { StoryWrapper } from "@/test/StoryWrapper";
import {
  InvitationsApiContext,
  type InvitationsApi,
} from "../invitations/invitationsApi";
import { CalendarApiContext, type CalendarApi } from "./calendarApi";
import { CalendarModule } from "./CalendarModule";
import type { CalendarEvent } from "./recurrence";

const invited = (id: string, status: string): CalendarEvent => ({
  id,
  title: `Review ${id}`,
  start: "2026-12-10T09:00:00",
  duration: "PT1H",
  timeZone: "UTC",
  calendarIds: { personal: true },
  participants: {
    o: { name: "Olga", email: "olga@example.test", roles: { owner: true } },
    me: { email: "a@example.test", participationStatus: status },
  },
});

const fakeApi = (events: CalendarEvent[]): CalendarApi => ({
  listAccounts: async () => [{ accountId: "acc-a", email: "a@example.test" }],
  listCalendars: async () => [
    { id: "personal", name: "Stalwart Calendar (a@example.test)" },
    { id: "work", name: "CONNECTIVE" },
  ],
  listEventsBefore: async () => events,
});

const Screen = ({
  events,
  answer = vi.fn(),
  french = false,
}: {
  events: CalendarEvent[];
  answer?: InvitationsApi["answer"];
  french?: boolean;
}) => (
  <StoryWrapper {...(french ? { i18nProvider: frenchProvider } : {})}>
    <CalendarApiContext.Provider value={fakeApi(events)}>
      <InvitationsApiContext.Provider value={{ answer }}>
        <CalendarModule initialDay="2026-12-10" />
      </InvitationsApiContext.Provider>
    </CalendarApiContext.Provider>
  </StoryWrapper>
);

describe("Agenda: calendars", () => {
  it("lists the calendars by a readable name, never by an address", async () => {
    const screen = await render(<Screen events={[]} />);

    await expect
      .element(screen.getByRole("button", { name: "Personal", exact: true }))
      .toBeVisible();
    await expect
      .element(screen.getByRole("button", { name: "CONNECTIVE", exact: true }))
      .toBeVisible();
    const side = screen.getByRole("complementary").element();
    expect(side.textContent).not.toContain("Stalwart");
    expect(side.textContent).not.toContain("@");
  });

  it("offers a short list of time zones", async () => {
    const screen = await render(<Screen events={[]} />);
    const zone = screen.getByRole("combobox", { name: "Time zone" });
    await expect.element(zone).toBeVisible();

    await zone.click();
    await vi.waitFor(() =>
      expect(page.getByRole("option").elements().length).toBeGreaterThan(0),
    );
    const labels = page
      .getByRole("option")
      .elements()
      .map((option) => option.textContent ?? "");
    expect(labels.length).toBeLessThan(60);
    expect(labels).toContain("UTC");
    expect(labels.some((label) => /^Paris \(UTC\+[12]\)$/.test(label))).toBe(
      true,
    );
  });
});

describe("Agenda: invitations", () => {
  it("answers an invitation and takes it off the pending list", async () => {
    const answer = vi.fn(async (_account: string, id: string, status: string) =>
      invited(id, status),
    );
    const screen = await render(
      <Screen events={[invited("e1", "needs-action")]} answer={answer} />,
    );
    const pending = screen.getByRole("region", { name: "Pending invitations" });
    await expect.element(pending.getByText("Review e1")).toBeVisible();
    await expect.element(pending.getByText("From Olga")).toBeVisible();

    await pending.getByRole("button", { name: "Maybe" }).click();

    expect(answer).toHaveBeenCalledWith("acc-a", "e1", "tentative");
    await expect
      .element(pending.getByText("No pending invitation."))
      .toBeVisible();
  });

  it("keeps the invitation and says so when the answer is not saved", async () => {
    const answer = vi.fn(async () => {
      throw new Error("down");
    });
    const screen = await render(
      <Screen events={[invited("e1", "needs-action")]} answer={answer} />,
    );

    await page.getByRole("button", { name: "Decline" }).click();

    await expect
      .element(screen.getByRole("alert"))
      .toHaveTextContent("Your answer could not be saved.");
    await expect.element(screen.getByText("Review e1").first()).toBeVisible();
  });

  it("does not list an invitation already answered", async () => {
    const screen = await render(
      <Screen events={[invited("e1", "accepted")]} />,
    );

    await expect
      .element(screen.getByText("No pending invitation."))
      .toBeVisible();
    await expect
      .element(screen.getByRole("button", { name: "Accept" }))
      .not.toBeInTheDocument();
  });
});

describe("Agenda: actions", () => {
  it("opens the new event form from the Nouvel événement button", async () => {
    await render(<Screen events={[]} />);

    await page.getByRole("button", { name: "New event" }).click();

    await expect
      .element(page.getByRole("dialog", { name: "New event" }))
      .toBeVisible();
    await expect.element(page.getByLabelText("Title")).toBeVisible();
  });

  it("opens a day from its number", async () => {
    const screen = await render(<Screen events={[]} />);

    await page
      .getByRole("button", { name: /Open Friday, December 11, 2026/ })
      .click();

    await expect
      .element(
        screen.getByRole("heading", { name: "Friday, December 11, 2026" }),
      )
      .toBeVisible();
  });
});

describe("Agenda: one surface", () => {
  it("is two raised tiles holding no nested frame or shadow, and one outline at a time", async () => {
    const screen = await render(<Screen events={[]} />);
    await expect
      .element(screen.getByRole("heading", { level: 2, name: /20\d\d/ }))
      .toBeVisible();

    const root = screen.getByRole("complementary").element().parentElement!;
    const framed = [root, ...root.children].filter((el) => {
      const style = getComputedStyle(el);
      const sides = ["Top", "Right", "Bottom", "Left"].filter(
        (side) =>
          parseFloat(
            style.getPropertyValue(`border-${side.toLowerCase()}-width`),
          ) > 0,
      );
      return sides.length === 4 || style.boxShadow !== "none";
    });
    // Amendment 2026-12-07: the side column and the agenda are two raised
    // tiles on the canvas; the root itself has no frame.
    expect(framed).toEqual([
      screen.getByRole("complementary").element(),
      root.querySelector(":scope > section"),
    ]);
    // A tile never holds another frame or shadow (buttons are controls).
    const nested = [
      ...root.querySelectorAll<HTMLElement>(
        "aside *:not(button, select, input, [role='combobox']), section *:not(button, select, input, [role='combobox'])",
      ),
    ].filter((el) => {
      const style = getComputedStyle(el);
      const sides = ["Top", "Right", "Bottom", "Left"].filter(
        (side) =>
          parseFloat(
            style.getPropertyValue(`border-${side.toLowerCase()}-width`),
          ) > 0,
      );
      return sides.length === 4 || style.boxShadow !== "none";
    });
    expect(nested).toEqual([]);

    const outlined = () =>
      [...root.querySelectorAll<HTMLElement>("*")].filter((el) => {
        const style = getComputedStyle(el);
        return (
          style.outlineStyle !== "none" && parseFloat(style.outlineWidth) > 0
        );
      });
    for (let i = 0; i < 8; i++) {
      await userEvent.keyboard("{Tab}");
      // Buttons animate their outline: the previous one may still be fading.
      await expect.poll(() => outlined().length).toBeLessThanOrEqual(1);
    }
  });
});

describe("Agenda: headings and day names", () => {
  it("has one h1 'Agenda', first, and no skipped heading level", async () => {
    await render(<Screen events={[invited("a", "accepted")]} french />);
    await expect
      .element(page.getByRole("heading", { level: 2, name: "décembre 2026" }))
      .toBeVisible();

    const headings = [
      ...document.querySelectorAll<HTMLElement>("h1, h2, h3, h4, h5, h6"),
    ].map((h) => Number(h.tagName[1]));
    expect(headings.filter((level) => level === 1)).toHaveLength(1);
    expect(headings[0]).toBe(1);
    headings.forEach((level, i) => {
      if (i > 0) expect(level - headings[i - 1]).toBeLessThanOrEqual(1);
    });
    await expect
      .element(page.getByRole("heading", { level: 1, name: "Agenda" }))
      .toBeInTheDocument();
  });

  it("names a day with its number of events, in the singular and the plural", async () => {
    await render(
      <Screen
        events={[
          invited("a", "accepted"),
          { ...invited("b", "accepted"), start: "2026-12-11T09:00:00" },
          { ...invited("c", "accepted"), start: "2026-12-11T10:00:00" },
        ]}
        french
      />,
    );

    await expect
      .element(
        page.getByRole("button", {
          name: "Ouvrir jeudi 10 décembre 2026, 1 événement",
          exact: true,
        }),
      )
      .toBeVisible();
    await expect
      .element(
        page.getByRole("button", {
          name: "Ouvrir vendredi 11 décembre 2026, 2 événements",
          exact: true,
        }),
      )
      .toBeVisible();
    await expect
      .element(
        page.getByRole("button", { name: "Ouvrir samedi 12 décembre 2026" }),
      )
      .toBeVisible();
  });

  it("shows four dots at most and '+N' for the rest", async () => {
    await render(
      <Screen
        events={Array.from({ length: 7 }, (_, i) => ({
          ...invited(`e${i}`, "accepted"),
          start: `2026-12-10T${String(8 + i).padStart(2, "0")}:00:00`,
        }))}
        french
      />,
    );

    await expect
      .element(page.getByText("+3", { exact: true }))
      .toBeInTheDocument();
  });
});
