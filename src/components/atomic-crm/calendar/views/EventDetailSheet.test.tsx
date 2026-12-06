import type { ComponentProps } from "react";
import { describe, expect, it } from "vitest";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { StoryWrapper } from "@/test/StoryWrapper";
import type { Appointment, AppointmentsApi } from "../editor/appointmentsApi";
import {
  InvitationsApiContext,
  type InvitationsApi,
} from "../invitations/invitationsApi";
import {
  CalendarApiContext,
  type CalendarApi,
  type CalendarInfo,
} from "./calendarApi";
import { CalendarModule } from "./CalendarModule";
import {
  EventActionsApiContext,
  type EventActionsApi,
} from "./eventActionsApi";
import { EventDetailSheet } from "./EventDetailSheet";
import type { CalendarEvent, Occurrence } from "./recurrence";
import type { ViewContext } from "./viewContext";

const ctx: ViewContext = { zone: "Europe/Paris", locale: "en", tones: {} };

// 09:00 in New York (UTC-5 in December) is 14:00 UTC, 15:00 in Paris.
const newYorkEvent: CalendarEvent = {
  id: "e1",
  title: "Budget review",
  start: "2026-12-10T09:00:00",
  duration: "PT1H",
  timeZone: "America/New_York",
  calendarIds: { work: true },
  participants: {
    p1: {
      email: "anna@example.test",
      name: "Anna",
      roles: { owner: true },
      participationStatus: "accepted",
    },
    p2: { email: "me@example.test", participationStatus: "needs-action" },
  },
};
const occurrence: Occurrence = {
  key: "e1",
  eventId: "e1",
  calendarId: "work",
  title: "Budget review",
  startMs: Date.UTC(2026, 11, 10, 14, 0),
  endMs: Date.UTC(2026, 11, 10, 15, 0),
  allDay: false,
  status: "confirmed",
};

const renderSheet = (
  props: Partial<ComponentProps<typeof EventDetailSheet>> = {},
) =>
  render(
    <StoryWrapper>
      <EventDetailSheet
        occurrence={occurrence}
        event={newYorkEvent}
        ctx={ctx}
        calendarName="Work"
        accountId="acc-a"
        accountEmail="anna@example.test"
        onClose={() => {}}
        onAnswer={async () => {}}
        onDelete={() => {}}
        onSaved={() => {}}
        {...props}
      />
    </StoryWrapper>,
  );

describe("EventDetailSheet", () => {
  it("shows the title, the time in the viewer's zone, the event's own zone, the calendar and the guests", async () => {
    await renderSheet();

    await expect.element(page.getByText("Budget review")).toBeVisible();
    await expect
      .element(page.getByText("Thursday, December 10, 2026"))
      .toBeVisible();
    await expect.element(page.getByText("15:00 - 16:00")).toBeVisible();
    await expect
      .element(page.getByText("09:00 New York (15:00 your time)"))
      .toBeVisible();
    await expect.element(page.getByText("Work")).toBeVisible();
    await expect
      .element(page.getByText("Anna · anna@example.test"))
      .toBeVisible();
    await expect.element(page.getByText("Accepté")).toBeVisible();
  });

  it("leaves out the own-zone line when the event is in the viewer's zone", async () => {
    await renderSheet({
      event: { ...newYorkEvent, timeZone: "Europe/Paris" },
    });

    await expect.element(page.getByText("15:00 - 16:00")).toBeVisible();
    await expect.element(page.getByText(/your time/)).not.toBeInTheDocument();
  });

  it("offers no answer on an event of its own", async () => {
    await renderSheet();

    await expect
      .element(page.getByRole("button", { name: "Delete" }))
      .toBeVisible();
    await expect
      .element(page.getByRole("button", { name: "Accept" }))
      .not.toBeInTheDocument();
  });

  it("offers no edit icon on an invitation, only the answers and delete", async () => {
    await renderSheet({ accountEmail: "me@example.test" });

    await expect
      .element(page.getByRole("button", { name: "Accept" }))
      .toBeVisible();
    await expect
      .element(page.getByRole("button", { name: "Maybe" }))
      .toBeVisible();
    await expect
      .element(page.getByRole("button", { name: "Decline" }))
      .toBeVisible();
    await expect
      .element(page.getByRole("button", { name: "Edit" }))
      .not.toBeInTheDocument();
  });

  it("says the event cannot be edited here when the CRM did not create it", async () => {
    await renderSheet();

    await page.getByRole("button", { name: "Edit" }).click();

    await expect
      .element(page.getByText("This event cannot be edited here."))
      .toBeVisible();
  });

  it("opens the appointment form with the saved title when the event has a CRM uid", async () => {
    const appointment: Appointment = {
      uid: "abc@crm",
      accountId: "acc-a",
      contactId: null,
      dealId: null,
      title: "Budget review",
      start: "2026-12-10T14:00:00Z",
      end: "2026-12-10T15:00:00Z",
      location: null,
      description: null,
      status: "confirmed",
      organizer: "anna@example.test",
      participants: [],
    };
    await renderSheet({
      event: { ...newYorkEvent, uid: "abc@crm" },
      appointmentsApi: {
        get: async () => appointment,
      } as unknown as AppointmentsApi,
    });

    await page.getByRole("button", { name: "Edit" }).click();

    await expect
      .element(page.getByLabelText("Title"))
      .toHaveValue("Budget review");
  });
});

// The same sheet, reached from each view of the Agenda.
const calendars: CalendarInfo[] = [{ id: "work", name: "Work" }];
const baseEvents: CalendarEvent[] = [
  {
    id: "solo",
    title: "Lunch",
    start: "2026-12-10T12:00:00",
    duration: "PT1H",
    timeZone: "UTC",
    calendarIds: { work: true },
  },
  {
    id: "inv",
    title: "Planning",
    start: "2026-12-10T09:00:00",
    duration: "PT1H",
    timeZone: "UTC",
    calendarIds: { work: true },
    participants: {
      o: {
        email: "boss@example.test",
        name: "Boss",
        roles: { owner: true },
        participationStatus: "accepted",
      },
      me: { email: "a@example.test", participationStatus: "needs-action" },
    },
  },
];

const Screen = ({ deleted = [] as string[] }: { deleted?: string[] }) => {
  const calendarApi: CalendarApi = {
    listAccounts: async () => [{ accountId: "acc-a", email: "a@example.test" }],
    listCalendars: async () => calendars,
    listEventsBefore: async () => baseEvents,
  };
  const invitationsApi: InvitationsApi = {
    answer: async (_account, eventId, status) => {
      const event = baseEvents.find((e) => e.id === eventId)!;
      return {
        ...event,
        participants: {
          ...event.participants,
          me: { email: "a@example.test", participationStatus: status },
        },
      };
    },
  };
  const eventActions: EventActionsApi = {
    deleteEvent: async (_account, eventId) => {
      deleted.push(eventId);
    },
  };
  return (
    <StoryWrapper>
      <CalendarApiContext.Provider value={calendarApi}>
        <InvitationsApiContext.Provider value={invitationsApi}>
          <EventActionsApiContext.Provider value={eventActions}>
            <CalendarModule initialDay="2026-12-10" />
          </EventActionsApiContext.Provider>
        </InvitationsApiContext.Provider>
      </CalendarApiContext.Provider>
    </StoryWrapper>
  );
};

const chooseView = (name: string) =>
  page.getByRole("button", { name, exact: true }).click();

describe("Agenda event detail", () => {
  it.each(["Month", "List", "Week", "Day"])(
    "opens the detail sheet when an event is tapped in the %s view",
    async (view) => {
      await render(<Screen />);
      await expect
        .element(page.getByRole("button", { name: "Details: Lunch" }))
        .toBeVisible();
      if (view !== "Month") await chooseView(view);

      await page.getByRole("button", { name: "Details: Lunch" }).click();

      await expect
        .element(page.getByRole("button", { name: "Delete" }))
        .toBeVisible();
    },
  );

  it("answers an invitation from the sheet and takes it off the pending list", async () => {
    await render(<Screen />);
    await page.getByRole("button", { name: "Details: Planning" }).click();
    // The side panel also has an "Accept"; the sheet is mounted last.
    const accept = page.getByRole("button", { name: "Accept" }).last();

    await accept.click();

    await expect.element(accept).toHaveAttribute("aria-pressed", "true");
    await expect
      .element(page.getByText("No pending invitation."))
      .toBeVisible();
  });

  it("opens the detail from the pending panel and the counter follows the answer", async () => {
    await render(<Screen />);
    await expect
      .element(page.getByText("1 pending invitation"))
      .toBeInTheDocument();

    await page
      .getByRole("button", { name: "View invitation: Planning" })
      .click();

    await expect
      .element(page.getByRole("button", { name: "Delete" }))
      .toBeVisible();
    await page.getByRole("button", { name: "Accept" }).last().click();
    await expect
      .element(page.getByText("1 pending invitation"))
      .not.toBeInTheDocument();
    await expect
      .element(page.getByText("No pending invitation."))
      .toBeInTheDocument();
  });

  it("hides a deleted event at once, offers Undo and brings the event back on Undo without sending anything", async () => {
    const deleted: string[] = [];
    await render(<Screen deleted={deleted} />);
    await page.getByRole("button", { name: "Details: Lunch" }).click();

    await page.getByRole("button", { name: "Delete" }).click();

    await expect.element(page.getByText("Event deleted: Lunch")).toBeVisible();
    await expect
      .element(page.getByRole("button", { name: "Details: Lunch" }))
      .not.toBeInTheDocument();

    await page.getByRole("button", { name: "Undo" }).click();

    await expect
      .element(page.getByRole("button", { name: "Details: Lunch" }))
      .toBeVisible();
    expect(deleted).toEqual([]);
  });
});
