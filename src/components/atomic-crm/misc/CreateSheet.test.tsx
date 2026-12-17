import { useState } from "react";
import { ResourceContextProvider } from "ra-core";
import { TextInput } from "@/components/admin/text-input";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import { beforeAll, describe, expect, it } from "vitest";

import { StoryWrapper } from "@/test/StoryWrapper";
import { CreateSheet } from "./CreateSheet";

// The open state lives below StoryWrapper, as in EditSheet.test.tsx.
const SheetPanel = () => {
  const [open, setOpen] = useState(false);

  return (
    <ResourceContextProvider value="tags">
      <button type="button" onClick={() => setOpen(true)}>
        Open create sheet
      </button>
      {open ? (
        <CreateSheet
          resource="tags"
          open={open}
          onOpenChange={setOpen}
          redirect={false}
          title="New tag"
        >
          <TextInput source="name" />
        </CreateSheet>
      ) : null}
    </ResourceContextProvider>
  );
};

const Harness = () => (
  <StoryWrapper data={{ tags: [] }} initialEntries={["/"]}>
    <SheetPanel />
  </StoryWrapper>
);

const openSheet = async () => {
  const screen = await render(<Harness />);
  await screen.getByRole("button", { name: "Open create sheet" }).click();
  return screen;
};

describe("CreateSheet unsaved changes", () => {
  beforeAll(() => {
    page.viewport(1600, 900);
  });

  it("asks before discarding typed input, and Cancel keeps the input", async () => {
    const screen = await openSheet();

    await screen.getByLabelText(/^name/i).fill("Grace");
    await screen.getByRole("button", { name: "Close" }).click();

    await expect
      .element(screen.getByRole("alertdialog", { name: "Unsaved changes" }))
      .toBeVisible();
    await screen.getByRole("button", { name: "Cancel" }).click();

    await expect
      .element(screen.getByRole("dialog", { name: "New tag" }))
      .toBeVisible();
    await expect.element(screen.getByLabelText(/^name/i)).toHaveValue("Grace");
  });

  it("closes the sheet after the user confirms the discard", async () => {
    const screen = await openSheet();

    await screen.getByLabelText(/^name/i).fill("Grace");
    await screen.getByRole("button", { name: "Close" }).click();
    await screen.getByRole("button", { name: "Leave without saving" }).click();

    await expect
      .element(screen.getByRole("dialog", { name: "New tag" }))
      .not.toBeInTheDocument();
  });

  it("closes directly when nothing was typed", async () => {
    const screen = await openSheet();

    await screen.getByRole("button", { name: "Close" }).click();

    await expect
      .element(screen.getByRole("dialog", { name: "New tag" }))
      .not.toBeInTheDocument();
  });

  it("closes after a successful save without asking", async () => {
    const screen = await openSheet();

    await screen.getByLabelText(/^name/i).fill("Grace");
    await screen.getByRole("button", { name: "Save" }).click();

    await expect
      .element(screen.getByRole("dialog", { name: "New tag" }))
      .not.toBeInTheDocument();
    await expect
      .element(screen.getByRole("alertdialog"))
      .not.toBeInTheDocument();
  });
});
