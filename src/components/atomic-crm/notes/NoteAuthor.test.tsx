import { describe, expect, it } from "vitest";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { ResourceContextProvider } from "ra-core";

import { StoryWrapper } from "@/test/StoryWrapper";
import type { ContactNote } from "../types";
import { Note } from "./Note";
import { NoteMobile } from "./NotesIteratorMobile";

// The HTTP provider's identity id is the session e-mail, not a number.
const signedInByEmail = {
  getIdentity: async () => ({ id: "me@example.test", fullName: "Me" }),
};

const buildNote = (overrides: Partial<ContactNote>): ContactNote => ({
  id: 1,
  contact_id: 3,
  text: "Called back",
  date: "2026-03-17T13:50:00.000Z",
  sales_id: 0,
  status: "warm",
  ...overrides,
});

const renderDesktop = (note: ContactNote, data = {}) =>
  render(
    <StoryWrapper authProvider={signedInByEmail} data={data}>
      <ResourceContextProvider value="contact_notes">
        <Note note={note} />
      </ResourceContextProvider>
    </StoryWrapper>,
  );

describe("the author of a note", () => {
  it("shows the e-mail of a colleague on the desktop note", async () => {
    await page.viewport(1440, 900);
    const screen = await renderDesktop(
      buildNote({ owner_id: 2, owner_email: "bob@example.test" }),
    );

    await expect
      .element(screen.getByText("bob@example.test added a note"))
      .toBeVisible();
  });

  it("says 'You' when the note belongs to the signed-in user", async () => {
    await page.viewport(1440, 900);
    const screen = await renderDesktop(
      buildNote({ owner_id: 1, owner_email: "me@example.test" }),
    );

    await expect.element(screen.getByText("You added a note")).toBeVisible();
  });

  it("looks the author up by owner id when the e-mail is absent", async () => {
    await page.viewport(1440, 900);
    const screen = await renderDesktop(
      buildNote({ owner_id: 2, owner_email: null }),
      { users: [{ id: 2, email: "carol@example.test" }] },
    );

    await expect
      .element(screen.getByText("carol@example.test added a note"))
      .toBeVisible();
  });

  it("names an unresolved author neutrally instead of showing '??'", async () => {
    await page.viewport(1440, 900);
    const screen = await renderDesktop(
      buildNote({ owner_id: 99, owner_email: null }),
      { users: [] },
    );

    await expect
      .element(screen.getByText("A team member added a note"))
      .toBeVisible();
  });

  it("names the author neutrally when the server hides the e-mail and only returns the caller's own user", async () => {
    await page.viewport(1440, 900);
    const screen = await renderDesktop(
      buildNote({ owner_id: 2, owner_email: null }),
      { users: [{ id: 1, email: "me@example.test" }] },
    );

    await expect
      .element(screen.getByText("A team member added a note"))
      .toBeVisible();
    await expect
      .element(screen.getByText("me@example.test"))
      .not.toBeInTheDocument();
  });

  it("shows the author e-mail, or 'Me', on the phone note", async () => {
    await page.viewport(390, 844);
    const render1 = (note: ContactNote) =>
      render(
        <StoryWrapper authProvider={signedInByEmail}>
          <NoteMobile note={note} contactId={3} />
        </StoryWrapper>,
      );

    const colleague = await render1(
      buildNote({ owner_id: 2, owner_email: "bob@example.test" }),
    );
    await expect.element(colleague.getByText("bob@example.test")).toBeVisible();
    await colleague.unmount();

    const mine = await render1(
      buildNote({ owner_id: 1, owner_email: "me@example.test" }),
    );
    await expect.element(mine.getByText("Me", { exact: true })).toBeVisible();
  });
});
