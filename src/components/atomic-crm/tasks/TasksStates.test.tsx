import { render } from "vitest-browser-react";
import { page } from "vitest/browser";

import { StoryWrapper } from "@/test/StoryWrapper";
import { TasksListContent } from "./TasksListContent";
import { TasksIterator } from "./TasksIterator";
import { ListBase, ResourceContextProvider } from "ra-core";

import { TASK_ROW_HEIGHT } from "../misc/rowHeights";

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

  it("reserves while loading the same row height as the loaded list", async () => {
    const screen = await renderList({
      data: {
        tasks: [
          {
            id: 1,
            contact_id: 1,
            type: "none",
            text: "Call back Ada",
            due_date: new Date().toISOString(),
            done_date: null,
            sales_id: 1,
          },
        ],
      },
    });
    await expect.element(screen.getByText("Call back Ada")).toBeVisible();

    const row = screen.getByText("Call back Ada").element().closest(".group")!;

    expect(row.getBoundingClientRect().height).toBe(TASK_ROW_HEIGHT);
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

describe("TasksIterator error state", () => {
  it("shows the error and lists the tasks after Try again", async () => {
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
    const screen = await render(
      <StoryWrapper
        dataProvider={{
          getList: async (resource) => {
            if (resource === "tasks" && isFailing)
              throw new Error("Server down");
            const data = resource === "tasks" ? [task] : [];
            return { data, total: data.length } as never;
          },
        }}
      >
        <ResourceContextProvider value="tasks">
          <ListBase>
            <TasksIterator />
          </ListBase>
        </ResourceContextProvider>
      </StoryWrapper>,
    );

    await expect
      .element(screen.getByText("Cannot load the data"))
      .toBeVisible();
    isFailing = false;
    await screen.getByRole("button", { name: "Try again" }).click();

    await expect.element(screen.getByText("Call back Ada")).toBeVisible();
  });
});
