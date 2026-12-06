import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { vi } from "vitest";
import { StoryWrapper } from "@/test/StoryWrapper";
import { writeMailDrag } from "../../mail/dragPayload";
import type { MessageContent } from "../../mail/reader/readerApi";
import type { MailEventApis } from "../editor/useEventFromMail";
import { CalendarApiContext, type CalendarApi } from "./calendarApi";
import { CalendarModule } from "./CalendarModule";
import { instantAt, parseDayKey } from "./zonedTime";

const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const at = (day: string, hour: number) =>
  new Date(instantAt({ ...parseDayKey(day), h: hour }, zone))
    .toISOString()
    .replace(".000Z", "Z");

const message = {
  id: "m1",
  threadId: "t1",
  subject: "Point projet",
  from: [{ name: "Zoe", email: "zoe@example.test" }],
  to: [{ name: null, email: "a@example.test" }],
  cc: [],
  replyTo: [],
  receivedAt: "2026-12-05T08:00:00Z",
  document: "",
  text: "",
  remoteImages: 0,
  imagesShown: false,
  attachments: [],
} as MessageContent;

const calendarApi: CalendarApi = {
  listAccounts: async () => [{ accountId: "acc-a", email: "a@example.test" }],
  listCalendars: async () => [{ id: "personal", name: "Personal" }],
  listEventsBefore: async () => [],
};

const apis = (candidates: { start: string; title: string }[] = []) => {
  const fake = {
    reader: {
      getContent: vi.fn(async () => message),
      getAppointments: vi.fn(async () => ({
        messageId: "m1",
        candidates: candidates.map((c) => ({ ...c, allDay: false as const })),
        outcome: null,
      })),
      setOutcome: vi.fn(async () => {}),
      clearOutcome: vi.fn(async () => {}),
    },
    appointments: {
      create: vi.fn(async () => ({ uid: "u1@crm" }) as never),
      cancel: vi.fn(async () => ({}) as never),
    },
  };
  return { fake, api: fake as unknown as MailEventApis };
};

const open = async (mailApis: MailEventApis) => {
  await page.viewport(1440, 900);
  await render(
    <StoryWrapper>
      <CalendarApiContext.Provider value={calendarApi}>
        <CalendarModule initialDay="2026-12-10" mailApis={mailApis} />
      </CalendarApiContext.Provider>
    </StoryWrapper>,
  );
};

const mailTransfer = () => {
  const transfer = new DataTransfer();
  writeMailDrag(transfer, {
    v: 1,
    accountId: "acc-mail",
    messages: [{ id: "m1", threadId: "t1", subject: "Point projet" }],
  });
  return transfer;
};

const dropOn = (element: Element, transfer: DataTransfer, clientY?: number) => {
  const init = {
    bubbles: true,
    cancelable: true,
    dataTransfer: transfer,
    clientY,
  };
  element.dispatchEvent(new DragEvent("dragover", init));
  element.dispatchEvent(new DragEvent("drop", init));
};

const monthCell = (label: RegExp) =>
  page.getByRole("button", { name: label }).element().closest("li")!;

describe("Mail dropped on the Agenda", () => {
  it("creates a one-hour event at 09:00 on the dropped month day and offers Undo", async () => {
    const { fake, api } = apis();
    await open(api);
    await expect
      .element(page.getByRole("button", { name: /December 12, 2026/ }))
      .toBeVisible();

    dropOn(monthCell(/December 12, 2026/), mailTransfer());

    await vi.waitFor(() =>
      expect(fake.appointments.create).toHaveBeenCalledTimes(1),
    );
    expect(fake.reader.getContent).toHaveBeenCalledWith("acc-mail", "m1", {
      showImages: false,
    });
    expect(fake.appointments.create).toHaveBeenCalledWith(
      "acc-a",
      expect.objectContaining({
        title: "Point projet",
        start: at("2026-12-12", 9),
        end: at("2026-12-12", 10),
      }),
    );
    await expect
      .element(page.getByText("Event created: Point projet"))
      .toBeVisible();

    await page.getByRole("button", { name: "Undo" }).click();

    await vi.waitFor(() =>
      expect(fake.appointments.cancel).toHaveBeenCalledWith("acc-a", "u1@crm"),
    );
  });

  it("uses the detected appointment when it is on the dropped day and records it", async () => {
    const { fake, api } = apis([
      { start: at("2026-12-12", 14), title: "Réunion" },
    ]);
    await open(api);
    await expect
      .element(page.getByRole("button", { name: /December 12, 2026/ }))
      .toBeVisible();

    dropOn(monthCell(/December 12, 2026/), mailTransfer());

    await vi.waitFor(() =>
      expect(fake.appointments.create).toHaveBeenCalledWith(
        "acc-a",
        expect.objectContaining({
          title: "Réunion",
          start: at("2026-12-12", 14),
        }),
      ),
    );
    expect(fake.reader.setOutcome).toHaveBeenCalledWith("acc-mail", "m1", {
      action: "inserted",
      eventId: "u1@crm",
    });
  });

  it("creates the event at the hour under the pointer in the week grid", async () => {
    const { fake, api } = apis();
    await open(api);
    await page.getByRole("button", { name: "Week", exact: true }).click();
    const column = page
      .getByRole("list", { name: "Saturday, December 12, 2026" })
      .element();
    const top = column.getBoundingClientRect().top;

    dropOn(column, mailTransfer(), top + 5 * 48 + 10);

    await vi.waitFor(() =>
      expect(fake.appointments.create).toHaveBeenCalledWith(
        "acc-a",
        expect.objectContaining({ start: at("2026-12-12", 5) }),
      ),
    );
  });

  it("ignores a drag that is not a mail", async () => {
    const { fake, api } = apis();
    await open(api);
    await expect
      .element(page.getByRole("button", { name: /December 12, 2026/ }))
      .toBeVisible();
    const cell = monthCell(/December 12, 2026/);
    const text = new DataTransfer();
    text.setData("text/plain", "hello");

    dropOn(cell, text);
    dropOn(cell, mailTransfer());

    await vi.waitFor(() =>
      expect(fake.appointments.create).toHaveBeenCalledTimes(1),
    );
    expect(fake.reader.getContent).toHaveBeenCalledTimes(1);
  });
});
