import { describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { ListBase, RecordContextProvider } from "ra-core";

import { buildContact, StoryWrapper } from "@/test/StoryWrapper";
import { NoteCreate } from "./NoteCreate";
import { NoteCreateSheet } from "./NoteCreateSheet";

const contact = buildContact({
  id: 1,
  first_name: "Ada",
  last_name: "Lovelace",
});
// The HTTP provider's identity id is the session e-mail, not a number.
const signedInByEmail = {
  getIdentity: async () => ({ id: "me@example.test", fullName: "Me" }),
};

describe("a new note", () => {
  it("is sent without sales_id from the contact record", async () => {
    await page.viewport(1440, 900);
    const create = vi.fn(async (_: string, params: { data: object }) => ({
      data: { id: 1, ...params.data },
    }));
    const screen = await render(
      <StoryWrapper
        data={{ contacts: [contact] }}
        authProvider={signedInByEmail}
        dataProvider={{ create } as never}
      >
        <ListBase resource="contact_notes" filter={{ contact_id: 1 }}>
          <RecordContextProvider value={contact}>
            <NoteCreate reference="contacts" />
          </RecordContextProvider>
        </ListBase>
      </StoryWrapper>,
    );

    await screen.getByPlaceholder("Add a note").fill("Called back");
    await screen.getByRole("button", { name: /add this note/i }).click();

    await expect.poll(() => create.mock.calls.length).toBe(1);
    const [resource, params] = create.mock.calls[0];
    expect(resource).toBe("contact_notes");
    expect(params.data).toMatchObject({ contact_id: 1, text: "Called back" });
    expect(params.data).not.toHaveProperty("sales_id");
  });

  it("is sent without sales_id from the phone sheet", async () => {
    await page.viewport(390, 844);
    const create = vi.fn(async (_: string, params: { data: object }) => ({
      data: { id: 1, ...params.data },
    }));
    const screen = await render(
      <StoryWrapper
        data={{ contacts: [contact] }}
        authProvider={signedInByEmail}
        dataProvider={{ create } as never}
      >
        <NoteCreateSheet open onOpenChange={() => {}} contact_id={1} />
      </StoryWrapper>,
    );

    await screen.getByPlaceholder("Add a note").fill("Met at the fair");
    await screen.getByRole("button", { name: /^save$/i }).click();

    await expect.poll(() => create.mock.calls.length).toBe(1);
    expect(create.mock.calls[0][1].data).toMatchObject({
      text: "Met at the fair",
    });
    expect(create.mock.calls[0][1].data).not.toHaveProperty("sales_id");
  });
});
