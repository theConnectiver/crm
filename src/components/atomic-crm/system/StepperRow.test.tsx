import { useState } from "react";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";

import { StoryWrapper } from "@/test/StoryWrapper";
import { StepperRow } from "./StepperRow";

const Demo = ({ start }: { start: number }) => {
  const [value, setValue] = useState(start);
  return (
    <StepperRow
      label="Score"
      value={value}
      min={0}
      max={6}
      step={0.5}
      onChange={setValue}
    />
  );
};

const show = (start: number) =>
  render(
    <StoryWrapper>
      <Demo start={start} />
    </StoryWrapper>,
  );

const group = () => page.getByRole("group", { name: "Score", exact: true });

describe("StepperRow", () => {
  it("steps the value by the step and writes it with the French decimal comma", async () => {
    await show(5);
    await expect.element(group().getByText("5", { exact: true })).toBeVisible();
    await group()
      .getByRole("button", { name: "Increase: Score", exact: true })
      .click();
    await expect
      .element(group().getByText("5,5", { exact: true }))
      .toBeVisible();
    await group()
      .getByRole("button", { name: "Decrease: Score", exact: true })
      .click();
    await group()
      .getByRole("button", { name: "Decrease: Score", exact: true })
      .click();
    await expect
      .element(group().getByText("4,5", { exact: true }))
      .toBeVisible();
  });

  it("disables decrease at the minimum and increase at the maximum", async () => {
    await show(0);
    await expect
      .element(
        group().getByRole("button", { name: "Decrease: Score", exact: true }),
      )
      .toBeDisabled();
    await expect
      .element(
        group().getByRole("button", { name: "Increase: Score", exact: true }),
      )
      .toBeEnabled();
  });

  it("never goes past the maximum when a step would overshoot it", async () => {
    await show(5.75);
    await group()
      .getByRole("button", { name: "Increase: Score", exact: true })
      .click();
    await expect.element(group().getByText("6", { exact: true })).toBeVisible();
    await expect
      .element(
        group().getByRole("button", { name: "Increase: Score", exact: true }),
      )
      .toBeDisabled();
  });
});
