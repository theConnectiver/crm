import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import { RecordContextProvider } from "ra-core";

import { StoryWrapper } from "@/test/StoryWrapper";
import { TagsListEdit } from "./TagsListEdit";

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
});
