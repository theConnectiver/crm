import { Form } from "ra-core";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";

import { StoryWrapper } from "@/test/StoryWrapper";
import { TaskFormContent } from "./TaskFormContent";

describe("TaskFormContent", () => {
  beforeAll(() => {
    page.viewport(390, 780);
  });
  afterAll(() => {
    page.viewport(1280, 800);
  });

  it("draws a single focus outline around the description field, never one around its label too", async () => {
    // Arrange
    const screen = await render(
      <StoryWrapper>
        <Form>
          <TaskFormContent />
        </Form>
      </StoryWrapper>,
    );
    await expect.element(screen.getByRole("textbox").first()).toBeVisible();
    const field = screen.getByRole("textbox").first().element() as HTMLElement;

    // Act
    field.focus();

    // Assert: one outline, on the field surface (it does not wrap the label)
    const outlined: HTMLElement[] = [];
    for (
      let node: HTMLElement | null = field;
      node && node.tagName !== "FORM";
      node = node.parentElement
    ) {
      const style = getComputedStyle(node);
      if (style.outlineStyle !== "none" && parseFloat(style.outlineWidth) > 0) {
        outlined.push(node);
      }
    }
    expect(outlined).toHaveLength(1);
    expect(outlined[0].querySelector("label")).toBeNull();
  });

  it("shows the stored due date as French 24 h text and picks a calendar day without losing the time", async () => {
    // Arrange: 4 Dec 2026 14:30 in Paris (13:30 UTC)
    const screen = await render(
      <StoryWrapper>
        <Form defaultValues={{ due_date: "2026-12-04T13:30:00.000Z" }}>
          <TaskFormContent />
        </Form>
      </StoryWrapper>,
    );
    const trigger = screen.getByLabelText(/due date/i);
    await expect.element(trigger).toHaveTextContent("4 Dec 2026, 14:30");
    expect(document.querySelector('input[type="datetime-local"]')).toBeNull();

    // Act: open the picker, pick the 11th, validate
    await trigger.click();
    await screen
      .getByRole("group", { name: "Calendar" })
      .getByRole("button", { name: /11 December 2026/ })
      .click();
    await screen.getByRole("button", { name: /^done$/i }).click();

    // Assert: the day moved, the 24 h time stayed
    await expect
      .element(screen.getByLabelText(/due date/i))
      .toHaveTextContent("11 Dec 2026, 14:30");
  });

  it("makes the due date button at least 44 px high below 768 px", async () => {
    // Arrange
    const screen = await render(
      <StoryWrapper>
        <Form defaultValues={{ due_date: "2026-12-04T13:30:00.000Z" }}>
          <TaskFormContent />
        </Form>
      </StoryWrapper>,
    );

    // Act
    const box = (
      await screen.getByLabelText(/due date/i).element()
    ).getBoundingClientRect();

    // Assert
    expect(box.height).toBeGreaterThanOrEqual(44);
  });
});
