import { useState } from "react";
import {
  ListBase,
  RecordContextProvider,
  ResourceContextProvider,
} from "ra-core";
import { Link, useLocation, useNavigate } from "react-router";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { TextInput } from "@/components/admin/text-input";
import {
  i18nProvider,
  testI18nProvider,
} from "@/components/atomic-crm/providers/commons/i18nProvider";
import {
  buildCompany,
  buildContact,
  buildDeal,
  StoryWrapper,
} from "@/test/StoryWrapper";
import { DealCreate } from "../deals/DealCreate";
import { DealEdit } from "../deals/DealEdit";
import { NoteCreate } from "../notes/NoteCreate";
import { TaskEdit } from "../tasks/TaskEdit";
import { CreateSheet } from "./CreateSheet";

// Guards "leave the page with unsaved typing": ra-core blocks the router
// navigation and asks through window.confirm. It only works on a data router.
const LeaveLink = ({ label = "Leave for contacts" }: { label?: string }) => (
  <Link to="/contacts">{label}</Link>
);

const Where = () => <p>{`At ${useLocation().pathname}`}</p>;

const SheetPanel = () => {
  const [open, setOpen] = useState(true);
  return (
    <ResourceContextProvider value="tags">
      <Where />
      {open ? null : <LeaveLink label="Leave from the page" />}
      <CreateSheet
        resource="tags"
        open={open}
        onOpenChange={setOpen}
        redirect={false}
        title="New tag"
      >
        <TextInput source="name" />
        {/* Inside the modal drawer: the rest of the page is inert while it is open. */}
        <LeaveLink />
      </CreateSheet>
    </ResourceContextProvider>
  );
};

const renderCompanyForm = (locale: typeof testI18nProvider) =>
  render(
    <StoryWrapper
      dataRouter
      i18nProvider={locale}
      initialEntries={["/companies/create"]}
      layoutChildren={<LeaveLink />}
    >
      <div />
    </StoryWrapper>,
  );

const renderSheet = () =>
  render(
    <StoryWrapper
      dataRouter
      data={{ tags: [] }}
      initialEntries={["/companies"]}
      layoutChildren={<SheetPanel />}
    >
      <div />
    </StoryWrapper>,
  );

describe("leaving a form with unsaved typing", () => {
  beforeAll(() => {
    page.viewport(1600, 900);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([
    ["en", testI18nProvider],
    ["fr", i18nProvider],
  ])(
    "asks for confirmation on the full-page company form (%s)",
    async (_locale, provider) => {
      const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
      const screen = await renderCompanyForm(provider);

      await screen.getByRole("textbox").first().fill("Acme Corp");
      await screen.getByRole("link", { name: "Leave for contacts" }).click();

      await expect
        .poll(() => confirm.mock.calls[0]?.[0])
        .toBe(provider.translate("ra.message.unsaved_changes"));
      // Cancelling keeps the user on the form with the typed value.
      await expect
        .element(screen.getByRole("textbox").first())
        .toHaveValue("Acme Corp");
    },
  );

  it("does not ask when nothing was typed on the company form", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const screen = await renderCompanyForm(testI18nProvider);
    await expect.element(screen.getByRole("textbox").first()).toBeVisible();

    await screen.getByRole("link", { name: "Leave for contacts" }).click();

    await expect
      .element(screen.getByRole("textbox").first())
      .not.toBeInTheDocument();
    expect(confirm).not.toHaveBeenCalled();
  });

  it("asks for confirmation from the create sheet", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const screen = await renderSheet();

    await screen.getByLabelText(/^name/i).fill("Grace");
    await screen.getByRole("link", { name: "Leave for contacts" }).click();

    await expect
      .poll(() => confirm.mock.calls[0]?.[0])
      .toBe(testI18nProvider.translate("ra.message.unsaved_changes"));
  });

  it("does not ask after a successful save from the create sheet", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const screen = await renderSheet();

    await screen.getByLabelText(/^name/i).fill("Grace");
    await screen.getByRole("button", { name: "Save" }).click();
    await expect
      .element(screen.getByRole("dialog", { name: "New tag" }))
      .not.toBeInTheDocument();
    await screen.getByRole("link", { name: "Leave from the page" }).click();

    await expect.element(screen.getByText("At /contacts")).toBeVisible();
    expect(confirm).not.toHaveBeenCalled();
  });
});

// Editors that open as a dialog make the rest of the page inert, so the test
// leaves through the router instead of a link.
let leave: () => void = () => {};
const Leaver = () => {
  const navigate = useNavigate();
  leave = () => void navigate("/contacts");
  return null;
};

const task = {
  id: 1,
  contact_id: 1,
  type: "none",
  text: "Call back",
  due_date: "2025-02-01T09:00:00.000Z",
  sales_id: 0,
};
const note = {
  id: 1,
  contact_id: 1,
  text: "Hi",
  date: "2025-01-01",
  sales_id: 0,
  status: "warm",
};

const editorData = {
  companies: [buildCompany()],
  contacts: [buildContact()],
  deals: [buildDeal()],
  tasks: [task],
  contact_notes: [note],
  organizations: [],
};

const editors: [string, string, () => React.ReactNode][] = [
  ["CompanyEdit", "/companies/1", () => null],
  ["ContactCreate", "/contacts/create", () => null],
  ["ContactEdit", "/contacts/1", () => null],
  [
    "DealCreate",
    "/companies",
    () => (
      <ResourceContextProvider value="deals">
        <DealCreate open />
      </ResourceContextProvider>
    ),
  ],
  [
    "DealEdit",
    "/companies",
    () => (
      <ResourceContextProvider value="deals">
        <DealEdit open id="1" />
      </ResourceContextProvider>
    ),
  ],
  [
    "TaskEdit",
    "/companies",
    () => <TaskEdit open taskId={1} close={() => {}} />,
  ],
  [
    "NoteCreate",
    "/companies",
    () => (
      <ResourceContextProvider value="contact_notes">
        <ListBase resource="contact_notes" perPage={5}>
          <RecordContextProvider value={buildContact()}>
            <NoteCreate reference="contacts" />
          </RecordContextProvider>
        </ListBase>
      </ResourceContextProvider>
    ),
  ],
];

const renderEditor = (entry: string, mount: () => React.ReactNode) =>
  render(
    <StoryWrapper
      dataRouter
      data={editorData}
      initialEntries={[entry]}
      layoutChildren={
        <>
          <Leaver />
          {mount()}
        </>
      }
    >
      <div />
    </StoryWrapper>,
  );

// The deal dialogs wait for the pipeline definition the server sends for /api/meta/*.
const stubPipeline = () => {
  const realFetch = globalThis.fetch;
  const json = (body: unknown) =>
    new Response(JSON.stringify(body), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  vi.stubGlobal(
    "fetch",
    (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      const url = String(input);
      if (url.includes("/api/meta/pipelines"))
        return Promise.resolve(json([{ id: 1, key: "sales" }]));
      if (url.includes("/api/meta/stages"))
        return Promise.resolve(
          json([
            {
              id: 1,
              pipeline_id: 1,
              position: 0,
              key: "opportunity",
              label: "Opportunity",
            },
          ]),
        );
      return realFetch(input, init);
    },
  );
};

describe("every guarded editor", () => {
  beforeAll(() => {
    page.viewport(1600, 900);
  });
  beforeEach(stubPipeline);
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it.each(editors)(
    "%s warns when leaving with unsaved typing",
    async (_name, entry, mount) => {
      const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
      const screen = await renderEditor(entry, mount);
      const field = screen.getByRole("textbox").first();

      await field.fill("Changed value");
      leave();

      await expect
        .poll(() => confirm.mock.calls[0]?.[0])
        .toBe(testI18nProvider.translate("ra.message.unsaved_changes"));
    },
  );

  it.each(editors)(
    "%s does not warn when nothing was typed",
    async (_name, entry, mount) => {
      const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
      const screen = await renderEditor(entry, mount);
      await expect.element(screen.getByRole("textbox").first()).toBeVisible();

      leave();

      await expect
        .element(screen.getByText("At /contacts"))
        .not.toBeInTheDocument();
      expect(confirm).not.toHaveBeenCalled();
    },
  );
});
