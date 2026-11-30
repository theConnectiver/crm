import { render } from "vitest-browser-react";
import { page, userEvent } from "vitest/browser";
import { vi } from "vitest";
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
}: {
  events: CalendarEvent[];
  answer?: InvitationsApi["answer"];
}) => (
  <StoryWrapper>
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
      .element(screen.getByRole("checkbox", { name: "Personal calendar" }))
      .toBeVisible();
    await expect
      .element(screen.getByRole("checkbox", { name: "CONNECTIVE" }))
      .toBeVisible();
    const side = screen.getByRole("complementary").element();
    expect(side.textContent).not.toContain("Stalwart");
    expect(side.textContent).not.toContain("@");
  });

  it("offers a short list of time zones", async () => {
    const screen = await render(<Screen events={[]} />);
    await expect.element(screen.getByLabelText("Time zone")).toBeVisible();

    const zone = page
      .getByLabelText("Time zone")
      .element() as HTMLSelectElement;
    const values = [...zone.options].map((o) => o.value);
    expect(values.length).toBeLessThan(60);
    expect(values).toContain("Europe/Paris");
    expect(values).toContain("UTC");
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
    await expect.element(page.getByLabelText("Titre")).toBeVisible();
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
  it("has no frame, shadow or nested background, and one outline at a time", async () => {
    const screen = await render(<Screen events={[]} />);
    await expect
      .element(screen.getByRole("heading", { level: 1 }))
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
    expect(framed).toEqual([]);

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
