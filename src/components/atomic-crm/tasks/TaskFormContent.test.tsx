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
});
