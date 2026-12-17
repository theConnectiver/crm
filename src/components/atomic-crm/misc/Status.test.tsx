import { page } from "vitest/browser";
import { render } from "vitest-browser-react";

import { StoryWrapper } from "@/test/StoryWrapper";
import { Status } from "./Status";

describe("Status chip", () => {
  it("shows an icon next to the visible status label, not colour alone", async () => {
    await render(
      <StoryWrapper>
        <Status status="hot" />
      </StoryWrapper>,
    );

    const label = page.getByText("Hot", { exact: true });
    await expect.element(label).toBeVisible();

    const chip = label.element().closest("span")!.parentElement!;
    expect(chip.querySelector("svg")).not.toBeNull();
    expect(chip.textContent?.trim()).toBe("Hot");
  });
});
