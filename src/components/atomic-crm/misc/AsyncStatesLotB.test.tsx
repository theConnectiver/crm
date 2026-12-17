import { ResourceContextProvider, ListContextProvider } from "ra-core";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";

import { buildContact, StoryWrapper } from "@/test/StoryWrapper";
import { DayGroupedActivity } from "../dashboard/DayGroupedActivity";
import { HubPage } from "../hub/HubPage";
import { NotesIterator } from "../notes/NotesIterator";
import { TagsPage } from "../tags/TagsPage";

const failing = () => Promise.reject(new Error("boom"));
const never = () => new Promise<never>(() => {});

const listContext = (overrides: Record<string, unknown>) =>
  ({
    data: [],
    error: null,
    isPending: false,
    refetch: () => {},
    resource: "contact_notes",
    filterValues: {},
    ...overrides,
  }) as never;

describe("async states of notes, tags, activity and the contact panel", () => {
  beforeAll(() => {
    page.viewport(1440, 900);
  });

  it("tags: shows one sentence when there is no tag", async () => {
    const screen = await render(
      <StoryWrapper data={{ tags: [] }}>
        <ResourceContextProvider value="tags">
          <TagsPage />
        </ResourceContextProvider>
      </StoryWrapper>,
    );
    await expect.element(screen.getByText(/No tags yet/)).toBeVisible();
  });

  it("tags: shows the error and Try again fetches the list again", async () => {
    let calls = 0;
    const getList = () => {
      calls += 1;
      return failing();
    };
    const screen = await render(
      <StoryWrapper dataProvider={{ getList }}>
        <ResourceContextProvider value="tags">
          <TagsPage />
        </ResourceContextProvider>
      </StoryWrapper>,
    );
    await expect
      .element(screen.getByText("Cannot load the data"))
      .toBeVisible();
    const before = calls;
    await screen.getByRole("button", { name: "Try again" }).click();
    await expect.poll(() => calls).toBeGreaterThan(before);
  });

  it("tags: shows no skeleton before 150 ms, then one", async () => {
    const screen = await render(
      <StoryWrapper dataProvider={{ getList: never }}>
        <ResourceContextProvider value="tags">
          <TagsPage />
        </ResourceContextProvider>
      </StoryWrapper>,
    );
    await expect.element(screen.getByRole("status")).toBeInTheDocument();
    expect(document.querySelector('[data-slot="skeleton"]')).toBeNull();
    await expect
      .poll(() => document.querySelector('[data-slot="skeleton"]'))
      .not.toBeNull();
  });

  it("notes: shows the error with Try again when the list failed", async () => {
    const refetch = vi.fn();
    const screen = await render(
      <StoryWrapper>
        <ListContextProvider
          value={listContext({ error: new Error("x"), refetch })}
        >
          <NotesIterator reference="contacts" />
        </ListContextProvider>
      </StoryWrapper>,
    );
    await expect
      .element(screen.getByText("Cannot load the data"))
      .toBeVisible();
    await screen.getByRole("button", { name: "Try again" }).click();
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it("notes: shows no skeleton before 150 ms while loading", async () => {
    const screen = await render(
      <StoryWrapper>
        <ListContextProvider value={listContext({ isPending: true })}>
          <NotesIterator reference="contacts" />
        </ListContextProvider>
      </StoryWrapper>,
    );
    await expect.element(screen.getByRole("status")).toBeInTheDocument();
    expect(document.querySelector('[data-slot="skeleton"]')).toBeNull();
  });

  it("activity: shows the empty sentence", async () => {
    const screen = await render(
      <StoryWrapper data={{ activity_log: [] } as never}>
        <DayGroupedActivity />
      </StoryWrapper>,
    );
    await expect.element(screen.getByText("No recent activity.")).toBeVisible();
  });

  it("activity: shows the error and Try again fetches again", async () => {
    let calls = 0;
    const getList = () => {
      calls += 1;
      return failing();
    };
    const screen = await render(
      <StoryWrapper dataProvider={{ getList }}>
        <DayGroupedActivity />
      </StoryWrapper>,
    );
    await expect
      .element(screen.getByText("Cannot load the data"))
      .toBeVisible();
    const before = calls;
    await screen.getByRole("button", { name: "Try again" }).click();
    await expect.poll(() => calls).toBeGreaterThan(before);
  });

  it("activity: shows no skeleton before 150 ms", async () => {
    const screen = await render(
      <StoryWrapper dataProvider={{ getList: never }}>
        <DayGroupedActivity />
      </StoryWrapper>,
    );
    await expect.element(screen.getByRole("status")).toBeInTheDocument();
    expect(document.querySelector('[data-slot="skeleton"]')).toBeNull();
  });

  it("contact panel: shows the empty sentence and keeps the add icon", async () => {
    const screen = await render(
      <StoryWrapper data={{ contacts: [buildContact({ id: 1 })] } as never}>
        <HubPage resource="contacts" id={1} />
      </StoryWrapper>,
    );
    await expect
      .element(screen.getByText("No notes for this contact."))
      .toBeVisible();
    await expect
      .element(screen.getByRole("button", { name: "Add a note" }))
      .toBeVisible();
  });

  it("contact panel: shows the error and Try again fetches the notes again", async () => {
    let calls = 0;
    const getList = (resource: string) => {
      if (resource === "contact_notes") {
        calls += 1;
        return failing();
      }
      return Promise.resolve({ data: [], total: 0 });
    };
    const screen = await render(
      <StoryWrapper
        data={{ contacts: [buildContact({ id: 1 })] } as never}
        dataProvider={{ getList } as never}
      >
        <HubPage resource="contacts" id={1} />
      </StoryWrapper>,
    );
    await expect
      .element(screen.getByText("Cannot load the data").first())
      .toBeVisible();
    const before = calls;
    await screen.getByRole("button", { name: "Try again" }).first().click();
    await expect.poll(() => calls).toBeGreaterThan(before);
  });
});
