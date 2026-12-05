import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { vi } from "vitest";
import { StoryWrapper } from "@/test/StoryWrapper";
import type { MailMessage, MessagePage } from "../mailbox-switch/mailApi";
import { NO_FILTERS, type ListFilters } from "./filterMessages";
import { ListPane } from "./ListPane";

// UI-37: the list pane shows a skeleton while loading, the shared error state
// with "Try again" when the list failed, the shared empty state for an empty
// folder, and the selection bar only while something is selected. English
// catalogue here (the default of the test wrapper).

const noop = () => {};

const quote: MailMessage = {
  id: "m1",
  threadId: null,
  mailboxIds: { inbox: true },
  keywords: {},
  from: [{ name: "Zoe Lang", email: "zoe@example.test" }],
  subject: "Quote",
  preview: "Hello",
  receivedAt: "2026-03-04T12:00:00Z",
  size: 10,
  hasAttachment: false,
};

const pageOf = (items: MailMessage[]): MessagePage => ({
  total: items.length,
  position: 0,
  items,
});

// A stand-in for the module's own queries: it lives under the "mail" key, so
// the pane's "Try again" must fetch it again.
const Probe = ({ fetcher }: { fetcher: () => Promise<string> }) => {
  useQuery({ queryKey: ["mail", "probe"], queryFn: fetcher });
  return null;
};

const Pane = ({
  data,
  error = null,
  isSearch = false,
  filters = NO_FILTERS,
  fetcher,
}: {
  data: MessagePage | undefined;
  error?: unknown;
  isSearch?: boolean;
  filters?: ListFilters;
  fetcher?: () => Promise<string>;
}) => {
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  return (
    <StoryWrapper>
      {fetcher ? <Probe fetcher={fetcher} /> : null}
      <ListPane
        title="Inbox"
        isSearch={isSearch}
        folders={[]}
        folderId="inbox"
        page={data}
        error={error}
        pageSize={50}
        position={0}
        accountKey="acc"
        q=""
        filters={filters}
        sortKey="newest"
        selected={selected}
        openId={null}
        notice={null}
        sent={false}
        acting={false}
        toolbarRef={{ current: null }}
        summary=""
        boxName={() => null}
        onSearch={noop}
        onFilters={noop}
        onSort={noop}
        onPosition={noop}
        onToggle={(id) =>
          setSelected((previous) => {
            const next = new Set(previous);
            if (!next.delete(id)) next.add(id);
            return next;
          })
        }
        onToggleAll={(ids) => setSelected(new Set(ids ?? []))}
        onAction={noop}
        onFlag={noop}
        onOpen={noop}
        onCompose={noop}
      />
    </StoryWrapper>
  );
};

describe("Mail list pane states", () => {
  it("shows a loading state, not the empty text, while the first page loads", async () => {
    await render(<Pane data={undefined} />);

    await expect
      .element(page.getByText("Loading", { exact: true }))
      .toBeInTheDocument();
    await expect
      .element(page.getByText("This folder is empty."))
      .not.toBeInTheDocument();
  });

  it("shows the error state with a Try again action that loads the mail data again", async () => {
    const fetcher = vi.fn(async () => "ok");
    await render(
      <Pane data={undefined} error={new Error("boom")} fetcher={fetcher} />,
    );
    await expect
      .element(page.getByRole("heading", { name: "Cannot load the data" }))
      .toBeVisible();
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));

    await page.getByRole("button", { name: "Try again" }).click();

    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
  });

  it("shows the empty state of a folder", async () => {
    await render(<Pane data={pageOf([])} />);

    await expect.element(page.getByText("This folder is empty.")).toBeVisible();
  });

  it("shows the empty state of a search and of filters", async () => {
    await render(<Pane data={pageOf([])} isSearch />);
    await expect.element(page.getByText("No message found.")).toBeVisible();
  });

  it("names the filters when they leave no message", async () => {
    await render(
      <Pane data={pageOf([])} filters={{ ...NO_FILTERS, unreadOnly: true }} />,
    );
    await expect
      .element(page.getByText("No message matches the filters."))
      .toBeVisible();
  });

  it("shows the selection bar only while a message is selected, and clears it with one icon", async () => {
    await render(<Pane data={pageOf([quote])} />);
    await expect.element(page.getByText("Quote").first()).toBeVisible();
    await expect.element(page.getByText("0 selected")).not.toBeInTheDocument();
    await expect
      .element(page.getByRole("button", { name: "Clear the selection" }))
      .not.toBeInTheDocument();

    await page.getByRole("checkbox", { name: "Select message Quote" }).click();

    await expect.element(page.getByText("1 selected")).toBeVisible();
    await page.getByRole("button", { name: "Clear the selection" }).click();
    await expect.element(page.getByText("1 selected")).not.toBeInTheDocument();
  });
});
