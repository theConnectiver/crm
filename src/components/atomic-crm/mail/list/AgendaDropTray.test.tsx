import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { vi } from "vitest";
import { StoryWrapper } from "@/test/StoryWrapper";
import { writeMailDrag } from "../dragPayload";
import type { MessageContent } from "../reader/readerApi";
import type { MailEventApis } from "../../calendar/editor/useEventFromMail";
import {
  dayKey,
  fieldsIn,
  instantAt,
  parseDayKey,
} from "../../calendar/views/zonedTime";
import { AgendaDropTray } from "./AgendaDropTray";

const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;

const message = {
  id: "m1",
  threadId: "t1",
  subject: "Point projet",
  from: [{ name: "Zoe", email: "zoe@example.test" }],
  to: [],
  cc: [],
  replyTo: [],
  receivedAt: "2026-12-05T08:00:00Z",
  document: "",
  text: "",
  remoteImages: 0,
  imagesShown: false,
  attachments: [],
} as MessageContent;

const fakes = () => {
  const fake = {
    reader: {
      getContent: vi.fn(async () => message),
      getAppointments: vi.fn(async () => ({
        messageId: "m1",
        candidates: [],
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

const startMailDrag = () => {
  const transfer = new DataTransfer();
  writeMailDrag(transfer, {
    v: 1,
    accountId: "acc",
    messages: [{ id: "m1", threadId: "t1", subject: "Point projet" }],
  });
  document.body.dispatchEvent(
    new DragEvent("dragstart", { bubbles: true, dataTransfer: transfer }),
  );
  return transfer;
};

describe("Agenda drop tray", () => {
  it("shows nothing until a mail is dragged", async () => {
    const { api } = fakes();
    await render(
      <StoryWrapper>
        <AgendaDropTray apis={api} />
      </StoryWrapper>,
    );

    expect(
      page.getByRole("region", { name: "Drop on the calendar" }).elements(),
    ).toHaveLength(0);
  });

  it.each([360, 390, 430])(
    "offers seven 44 px day targets while a mail is dragged, at %i px",
    async (width) => {
      const { api } = fakes();
      await page.viewport(width, 780);
      await render(
        <StoryWrapper>
          <AgendaDropTray apis={api} />
        </StoryWrapper>,
      );

      startMailDrag();

      await expect
        .element(page.getByRole("region", { name: "Drop on the calendar" }))
        .toBeVisible();
      const days = page.getByLabelText(/^Create an event on /).elements();
      expect(days).toHaveLength(7);
      for (const day of days) {
        const box = day.getBoundingClientRect();
        expect(box.width).toBeGreaterThanOrEqual(44);
        expect(box.height).toBeGreaterThanOrEqual(44);
      }
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
    },
  );

  it("creates an event at 09:00 on the dropped day, offers Undo and hides the tray", async () => {
    const { fake, api } = fakes();
    await page.viewport(390, 780);
    await render(
      <StoryWrapper>
        <AgendaDropTray apis={api} />
      </StoryWrapper>,
    );
    const transfer = startMailDrag();
    await expect
      .element(page.getByRole("region", { name: "Drop on the calendar" }))
      .toBeVisible();
    const first = page.getByLabelText(/^Create an event on /).elements()[0]!;
    const init = { bubbles: true, cancelable: true, dataTransfer: transfer };

    first.dispatchEvent(new DragEvent("dragover", init));
    first.dispatchEvent(new DragEvent("drop", init));

    const today = dayKey(fieldsIn(Date.now(), zone));
    const expected = new Date(instantAt({ ...parseDayKey(today), h: 9 }, zone))
      .toISOString()
      .replace(".000Z", "Z");
    await vi.waitFor(() =>
      expect(fake.appointments.create).toHaveBeenCalledWith(
        "acc",
        expect.objectContaining({ title: "Point projet", start: expected }),
      ),
    );
    await expect
      .element(page.getByText("Event created: Point projet"))
      .toBeVisible();
    await expect
      .element(page.getByRole("button", { name: "Undo" }))
      .toBeVisible();
    expect(
      page.getByRole("region", { name: "Drop on the calendar" }).elements(),
    ).toHaveLength(0);
  });
});
