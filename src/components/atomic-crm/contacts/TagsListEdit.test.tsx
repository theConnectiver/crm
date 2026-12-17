import { afterEach, describe, expect, it } from "vitest";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { RecordContextProvider } from "ra-core";
import { toast } from "sonner";

import { buildContact, StoryWrapper } from "@/test/StoryWrapper";
import { TagsListEdit } from "./TagsListEdit";

const contact = buildContact({ id: 1, tags: [1] });
const makeData = () =>
  ({
    contacts: [contact],
    tags: [
      { id: 1, name: "Hot", color: "#eee" },
      { id: 2, name: "Cold", color: "#ddd" },
    ],
  }) as never;

const renderWith = (update: () => Promise<never>) =>
  render(
    <StoryWrapper data={makeData()} dataProvider={{ update }}>
      <RecordContextProvider value={contact}>
        <TagsListEdit />
      </RecordContextProvider>
    </StoryWrapper>,
  );

describe("TagsListEdit optimistic update", () => {
  afterEach(() => {
    toast.dismiss();
  });

  it("shows an error when the server rejects adding a tag", async () => {
    await page.viewport(1440, 900);
    const screen = await renderWith(() => Promise.reject(new Error("boom")));

    await screen.getByRole("button", { name: "Add tag" }).click();
    await page.getByRole("menuitem", { name: "Cold" }).click();

    await expect
      .element(page.getByText("Tags could not be updated. Change reverted."))
      .toBeVisible();
  });
});
