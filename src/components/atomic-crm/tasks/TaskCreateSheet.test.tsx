import { describe, expect, it, vi } from "vitest";
import { render } from "vitest-browser-react";
import { userEvent } from "vitest/browser";
import { Mobile } from "./TaskCreateSheet.stories";
import { useDataProvider, type DataProvider } from "ra-core";
import { buildContact, StoryWrapper } from "@/test/StoryWrapper";
import { TaskCreateSheet } from "./TaskCreateSheet";

describe("TaskCreateSheet", () => {
  it("creates a task for a selected contact and updates last_seen", async () => {
    let dataProvider: DataProvider | null = null;
    const DataProviderListener = () => {
      dataProvider = useDataProvider();
      return null;
    };
    const originalLastSeen = "2025-01-02T10:00:00.000Z";

    const screen = await render(
      <Mobile
        data={{
          contacts: [
            buildContact({
              first_name: "Ada",
              id: 1,
              last_name: "Lovelace",
              last_seen: "2025-01-01T10:00:00.000Z",
              nb_tasks: 1,
            }),
            buildContact({
              first_name: "Grace",
              id: 2,
              last_name: "Hopper",
              last_seen: originalLastSeen,
            }),
          ],
          tasks: [
            {
              contact_id: 1,
              due_date: "2025-01-03T12:00:00.000Z",
              id: 1,
              sales_id: 0,
              text: "Existing seeded task",
              type: "email",
            },
          ],
        }}
      >
        <DataProviderListener />
      </Mobile>,
    );

    await screen
      .getByLabelText(/description/i)
      .fill("Follow up about onboarding");

    const [contactInput, typeInput] = screen.getByRole("combobox").all();

    await contactInput.click();
    await screen.getByText("Grace Hopper").click();

    await typeInput.click();
    const typeOptions = screen.getByRole("listbox");
    await typeOptions.getByText("Call").click();

    const dueDateInput = screen.getByLabelText(/due date/i);
    await dueDateInput.clear();
    await dueDateInput.fill("2026-03-06T12:30");

    await screen.getByRole("button", { name: /^save$/i }).click();

    await expect
      .element(screen.getByText("Create Task"))
      .not.toBeInTheDocument();
    expect(screen.getByText("Task added").query()).toBeNull();

    await expect
      .poll(async () => {
        const { data } = await dataProvider!.getList("tasks", {
          filter: {},
          pagination: { page: 1, perPage: 10 },
          sort: { field: "id", order: "ASC" },
        });
        return data.some((task) => task.text === "Follow up about onboarding");
      })
      .toBe(true);

    const tasks = await dataProvider!.getList("tasks", {
      filter: {},
      pagination: { page: 1, perPage: 10 },
      sort: { field: "id", order: "ASC" },
    });
    const createdTask = tasks.data.find(
      (task) => task.text === "Follow up about onboarding",
    );

    expect(createdTask).toMatchObject({
      contact_id: 2,
      text: "Follow up about onboarding",
      type: "call",
    });
    expect(tasks.data).toHaveLength(2);

    await expect
      .poll(async () => {
        const { data } = await dataProvider!.getOne("contacts", { id: 2 });
        return data.last_seen;
      })
      .not.toBe(originalLastSeen);
    const updatedContact = await dataProvider!.getOne("contacts", {
      id: 2,
    });
    expect(updatedContact.data.nb_tasks).toBe(1);
  });

  it("draws the focus outline of the description on its field surface only, never around the label too", async () => {
    const screen = await render(<Mobile />);

    await screen.getByLabelText(/description/i).click();

    const input = document.activeElement as HTMLElement;
    const item = input.closest<HTMLElement>('[data-slot="form-item"]')!;
    expect(getComputedStyle(input).outlineWidth).toBe("2px");
    expect(getComputedStyle(item).outlineStyle).toBe("none");
  });

  it("draws a single focus outline on a date field: its input field, not the form item around the label", async () => {
    const screen = await render(<Mobile />);

    await expect
      .poll(() => document.querySelector('input[type="datetime-local"]'))
      .not.toBeNull();
    const date = document.querySelector<HTMLInputElement>(
      'input[type="datetime-local"]',
    )!;
    await userEvent.click(date);

    const item = date.closest<HTMLElement>('[data-slot="form-item"]')!;
    const field = date.closest<HTMLElement>('[data-slot="input-field"]')!;
    expect(screen).toBeDefined();
    expect(getComputedStyle(field).outlineWidth).toBe("2px");
    expect(getComputedStyle(item).outlineStyle).toBe("none");
    expect(getComputedStyle(date).outlineWidth).toBe("0px");
  });

  it("creates the task without sales_id, the server sets its owner", async () => {
    const create = vi.fn(async (_: string, params: { data: object }) => ({
      data: { id: 9, ...params.data },
    }));
    const screen = await render(
      <StoryWrapper
        data={{ contacts: [buildContact({ id: 1 })] }}
        authProvider={{
          getIdentity: async () => ({ id: "me@example.test", fullName: "Me" }),
        }}
        dataProvider={{ create } as never}
      >
        <TaskCreateSheet open onOpenChange={() => {}} contact_id={1} />
      </StoryWrapper>,
    );

    await screen.getByLabelText(/description/i).fill("Call back");
    await screen.getByRole("button", { name: /^save$/i }).click();

    await expect.poll(() => create.mock.calls.length).toBe(1);
    expect(create.mock.calls[0][1].data).toMatchObject({
      contact_id: 1,
      text: "Call back",
    });
    expect(create.mock.calls[0][1].data).not.toHaveProperty("sales_id");
  });
});
