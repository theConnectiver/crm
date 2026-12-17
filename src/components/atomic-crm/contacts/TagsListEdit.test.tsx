import { afterEach, describe, expect, it } from "vitest";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { RecordContextProvider, useGetOne } from "ra-core";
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

// The record comes from the query cache (as in the edit page), so the
// optimistic cache write is what re-renders the tag list.
const LiveContact = () => {
  const { data } = useGetOne("contacts", { id: contact.id });
  if (!data) return null;
  return (
    <RecordContextProvider value={data}>
      <TagsListEdit />
    </RecordContextProvider>
  );
};

const renderWith = (update: () => Promise<never>) =>
  render(
    <StoryWrapper data={makeData()} dataProvider={{ update }}>
      <LiveContact />
    </StoryWrapper>,
  );

describe("TagsListEdit optimistic update", () => {
  afterEach(() => {
    toast.dismiss();
  });

  it("shows an added tag before the server answers", async () => {
    await page.viewport(1440, 900);
    const screen = await renderWith(() => new Promise(() => {}));

    await screen.getByRole("button", { name: "Add tag" }).click();
    await page.getByRole("menuitem", { name: "Cold" }).click();

    await expect.element(page.getByTitle("Cold")).toBeVisible();
  });

  it("removes a tag before the server answers", async () => {
    await page.viewport(1440, 900);
    const screen = await renderWith(() => new Promise(() => {}));
    await expect.element(page.getByTitle("Hot")).toBeVisible();

    await screen.getByRole("button", { name: "Remove" }).click();

    await expect.element(page.getByTitle("Hot")).not.toBeInTheDocument();
  });

  it("restores the tag and shows an error when removing is rejected", async () => {
    await page.viewport(1440, 900);
    const screen = await renderWith(() => Promise.reject(new Error("boom")));

    await screen.getByRole("button", { name: "Remove" }).click();

    await expect
      .element(page.getByText("Tags could not be updated. Change reverted."))
      .toBeVisible();
    await expect.element(page.getByTitle("Hot")).toBeVisible();
  });

  it("drops the added tag and shows an error when the server rejects", async () => {
    await page.viewport(1440, 900);
    const screen = await renderWith(() => Promise.reject(new Error("boom")));

    await screen.getByRole("button", { name: "Add tag" }).click();
    await page.getByRole("menuitem", { name: "Cold" }).click();

    await expect
      .element(page.getByText("Tags could not be updated. Change reverted."))
      .toBeVisible();
    await expect.element(page.getByTitle("Cold")).not.toBeInTheDocument();
  });
});
