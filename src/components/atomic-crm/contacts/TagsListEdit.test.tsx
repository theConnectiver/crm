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

describe("TagsListEdit", () => {
  it("offers all 25 tags in the add menu and filters them locally", async () => {
    const tags = Array.from({ length: 25 }, (_, index) => ({
      id: index + 1,
      name: `Tag ${String(index + 1).padStart(2, "0")}`,
      color: "#99c1de",
    }));

    await render(
      <StoryWrapper data={{ tags }}>
        <RecordContextProvider value={{ id: 1, tags: [] }}>
          <TagsListEdit />
        </RecordContextProvider>
      </StoryWrapper>,
    );

    await page.getByRole("button", { name: "Add tag" }).click();
    await expect.element(page.getByText("Tag 25")).toBeInTheDocument();

    await page.getByRole("searchbox").fill("Tag 2");
    await expect.element(page.getByText("Tag 21")).toBeInTheDocument();
    await expect.element(page.getByText("Tag 05")).not.toBeInTheDocument();
  });

  it.each([
    { total: 1000, visible: true },
    { total: 2, visible: false },
  ])(
    "shows the refine-search hint in the add menu only when total exceeds returned ($total)",
    async ({ total, visible }) => {
      const tags = [1, 2].map((id) => ({
        id,
        name: `Tag ${id}`,
        color: "#99c1de",
      }));

      await render(
        <StoryWrapper
          data={{ tags }}
          dataProvider={{
            getList: (async () => ({ data: tags, total })) as never,
          }}
        >
          <RecordContextProvider value={{ id: 1, tags: [] }}>
            <TagsListEdit />
          </RecordContextProvider>
        </StoryWrapper>,
      );

      await page.getByRole("button", { name: "Add tag" }).click();
      await expect.element(page.getByText("Tag 2")).toBeInTheDocument();
      const hint = page.getByText(/Type to refine/);
      if (visible) {
        await expect.element(hint).toBeVisible();
      } else {
        await expect.element(hint).not.toBeInTheDocument();
      }
    },
  );
});
