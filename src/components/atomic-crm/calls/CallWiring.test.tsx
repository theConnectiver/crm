import type { ReactNode } from "react";
import { RecordContextProvider } from "ra-core";
import { describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { buildContact, StoryWrapper } from "@/test/StoryWrapper";
import { ContactPersonalInfo } from "../contacts/ContactPersonalInfo";
import { EditableContactValues } from "../contacts/EditableContactValues";
import { AgendaItemRow } from "../dashboard/AgendaItemRow";
import { HubPage } from "../hub/HubPage";
import CallResultHost from "./CallResultCard";

const phone = [{ number: "06 12 34 56 78", type: "Work" as const }];
const ada = buildContact({
  id: 1,
  first_name: "Ada",
  last_name: "Lovelace",
  phone_jsonb: phone,
});

const renderCaller = (children: ReactNode) => {
  const create = vi.fn(async (_resource: string, { data }: any) => ({
    data: { id: 99, ...data },
  }));
  const screen = render(
    <StoryWrapper
      dataProvider={{ create }}
      data={{ contacts: [ada] }}
      layoutChildren={<CallResultHost />}
    >
      {children}
    </StoryWrapper>,
  );
  return { screen, create };
};

const saved = (create: ReturnType<typeof vi.fn>, resource: string) =>
  create.mock.calls
    .filter(([name]) => name === resource)
    .map(([, p]) => p.data);

/** After the caller's tel: link was followed: log the call and schedule a follow-up. */
const logCall = async () => {
  await expect.element(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("radio", { name: "Voicemail", exact: true }).click();
  await page
    .getByRole("textbox", { name: /short note/i })
    .fill("Left a message");
  await page.getByLabelText(/follow-up call/i).fill("2030-05-04");
  await page.getByRole("button", { name: "Save" }).click();
};

const expectSaved = async (create: ReturnType<typeof vi.fn>) => {
  await expect.poll(() => saved(create, "tasks").length).toBe(1);
  expect(saved(create, "contact_notes")[0]).toMatchObject({
    contact_id: 1,
    text: "Voicemail\nLeft a message",
  });
  expect(saved(create, "tasks")[0]).toMatchObject({
    contact_id: 1,
    type: "call",
  });
};

describe("call-result card wiring of the tel: links", () => {
  it("opens from the hub header Call link", async () => {
    const { screen, create } = renderCaller(
      <HubPage resource="contacts" id={1} />,
    );
    await (
      await screen
    )
      .getByRole("link", { name: "Call", exact: true })
      .click();
    await logCall();
    await expectSaved(create);
  });

  it("opens from the phone link of the contact aside", async () => {
    const { create } = renderCaller(
      <RecordContextProvider value={ada}>
        <ContactPersonalInfo />
      </RecordContextProvider>,
    );
    await page.getByRole("link", { name: "06 12 34 56 78" }).click();
    await logCall();
    await expectSaved(create);
  });

  it("opens from the editable phone link of the hub info panel", async () => {
    const { create } = renderCaller(
      <RecordContextProvider value={ada}>
        <EditableContactValues field="phone_jsonb" />
      </RecordContextProvider>,
    );
    await page.getByRole("link", { name: "06 12 34 56 78" }).click();
    await logCall();
    await expectSaved(create);
  });

  it("opens from the agenda row Call action", async () => {
    const { create } = renderCaller(
      <ul>
        <AgendaItemRow
          item={{
            key: "event:1",
            kind: "event",
            title: "Visit",
            time: "09:30",
            sortMs: 1,
            contactId: 1,
            location: null,
          }}
          contact={{
            id: 1,
            first_name: "Ada",
            last_name: "Lovelace",
            company_id: null,
            phone_jsonb: phone,
          }}
        />
      </ul>,
    );
    await userEvent.click(page.getByRole("button", { name: /more actions/i }));
    await page.getByRole("menuitem", { name: "Call" }).click();
    await logCall();
    await expectSaved(create);
  });
});
