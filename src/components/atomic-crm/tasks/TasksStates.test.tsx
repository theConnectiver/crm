import { render } from "vitest-browser-react";
import { page } from "vitest/browser";

import { StoryWrapper } from "@/test/StoryWrapper";
import { TasksListContent } from "./TasksListContent";

const renderList = (
  props: Omit<React.ComponentProps<typeof StoryWrapper>, "children">,
) =>
  render(
    <StoryWrapper {...props}>
      <TasksListContent />
    </StoryWrapper>,
  );

const skeleton = () => document.querySelector('[data-slot="skeleton"]');

describe("Tasks list states", () => {
  beforeAll(() => {
    page.viewport(1440, 900);
  });

  it("tells that tasks will appear here when there is none", async () => {
    const screen = await renderList({ data: { tasks: [] } });

    await expect
      .element(
        screen.getByText("Tasks added to your contacts will appear here."),
      )
      .toBeVisible();
  });

  it("shows the error and lists the tasks when Try again is pressed", async () => {
    let isFailing = true;
    const task = {
      id: 1,
      contact_id: 1,
      type: "none",
      text: "Call back Ada",
      due_date: new Date().toISOString(),
      done_date: null,
      sales_id: 1,
    };
    const screen = await renderList({
      dataProvider: {
        getList: async (resource) => {
          if (resource === "tasks" && isFailing) {
            throw new Error("Server down");
          }
          const data = resource === "tasks" ? [task] : [];
          return { data, total: data.length } as never;
        },
      },
    });

    await expect
      .element(screen.getByText("Cannot load the data"))
      .toBeVisible();
    isFailing = false;
    await screen.getByRole("button", { name: "Try again" }).click();

    await expect.element(screen.getByText("Call back Ada")).toBeVisible();
  });

  describe("while loading", () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it("shows no skeleton before 150 ms", async () => {
      await renderList({
        dataProvider: { getList: () => new Promise(() => {}) },
      });

      await vi.advanceTimersByTimeAsync(149);

      expect(skeleton()).toBeNull();
    });
  });
});
