import { useState } from "react";
import { ResourceContextProvider } from "ra-core";
import { TextInput } from "@/components/admin/text-input";
import { useLocation } from "react-router";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { beforeAll, describe, expect, it } from "vitest";

import {
  buildCompany,
  buildContact,
  buildDeal,
  StoryWrapper,
} from "@/test/StoryWrapper";
import { DealCardContent } from "../deals/DealCard";
import { EditSheet } from "./EditSheet";

const LocationProbe = () => {
  const location = useLocation();
  return (
    <output data-testid="location">
      {location.pathname}
      {location.search}
    </output>
  );
};

const tagData = {
  organizations: [],
  users: [],
  tags: [{ id: 1, name: "VIP", color: "blue-500" }],
};

const contactData = {
  organizations: [],
  users: [],
  contacts: [
    buildContact({
      first_name: "Ada",
      id: 1,
      last_name: "Lovelace",
      last_seen: "2025-01-05T10:00:00.000Z",
    }),
  ],
};

type DataProviderOverrides = Parameters<typeof StoryWrapper>[0]["dataProvider"];

// The open state lives below StoryWrapper: a state change above it would re-create
// the dashboard slot and remount the trigger, which is not how the app behaves.
const SheetPanel = () => {
  const [open, setOpen] = useState(false);

  return (
    <ResourceContextProvider value="tags">
      <button type="button" onClick={() => setOpen(true)}>
        Open edit sheet
      </button>
      {open ? (
        <EditSheet
          resource="tags"
          id={1}
          open={open}
          onOpenChange={setOpen}
          redirect={false}
          title="Edit tag"
        >
          <TextInput source="name" />
        </EditSheet>
      ) : null}
      <LocationProbe />
    </ResourceContextProvider>
  );
};

const SheetHarness = ({
  dataProvider,
}: {
  dataProvider?: DataProviderOverrides;
}) => (
  <StoryWrapper
    data={tagData}
    dataProvider={dataProvider}
    initialEntries={["/"]}
  >
    <SheetPanel />
  </StoryWrapper>
);

const ContactListHarness = () => (
  <StoryWrapper data={contactData} initialEntries={["/contacts"]}>
    {null}
  </StoryWrapper>
);

const DealCardHarness = () => (
  <StoryWrapper
    data={
      {
        organizations: [],
        users: [],
        companies: [buildCompany({ id: 1, name: "Acme" })],
        deals: [buildDeal({ id: 1, name: "Acme deal" })],
      } as Parameters<typeof StoryWrapper>[0]["data"]
    }
    initialEntries={["/"]}
  >
    <ResourceContextProvider value="deals">
      <DealCardContent deal={buildDeal({ id: 1, name: "Acme deal" })} />
      <LocationProbe />
    </ResourceContextProvider>
  </StoryWrapper>
);

describe("EditSheet", () => {
  beforeAll(() => {
    page.viewport(1600, 900);
  });

  it("opens a dialog without changing the address", async () => {
    const screen = await render(<SheetHarness />);

    await screen.getByRole("button", { name: "Open edit sheet" }).click();

    await expect
      .element(screen.getByRole("dialog", { name: "Edit tag" }))
      .toBeVisible();
    await expect.element(screen.getByTestId("location")).toHaveTextContent("/");
  });

  it("closes with Escape and gives the focus back to the trigger", async () => {
    const screen = await render(<SheetHarness />);
    const trigger = screen.getByRole("button", { name: "Open edit sheet" });

    await trigger.click();
    await expect
      .element(screen.getByRole("dialog", { name: "Edit tag" }))
      .toBeVisible();

    await userEvent.keyboard("{Escape}");

    await expect
      .element(screen.getByRole("dialog", { name: "Edit tag" }))
      .not.toBeInTheDocument();
    await expect.poll(() => document.activeElement).toBe(trigger.element());
  });

  it("asks before discarding unsaved changes, and Cancel keeps the sheet open", async () => {
    const screen = await render(<SheetHarness />);

    await screen.getByRole("button", { name: "Open edit sheet" }).click();
    await screen.getByLabelText(/^name/i).fill("Grace");
    await screen.getByRole("button", { name: "Close" }).click();

    await expect
      .element(screen.getByRole("alertdialog", { name: "Unsaved changes" }))
      .toBeVisible();
    await expect
      .element(screen.getByRole("dialog", { name: "Edit tag" }))
      .toBeVisible();

    await screen.getByRole("button", { name: "Cancel" }).click();

    await expect
      .element(screen.getByRole("alertdialog", { name: "Unsaved changes" }))
      .not.toBeInTheDocument();
    await expect
      .element(screen.getByRole("dialog", { name: "Edit tag" }))
      .toBeVisible();
  });

  it("saves and closes the sheet", async () => {
    const screen = await render(<SheetHarness />);

    await screen.getByRole("button", { name: "Open edit sheet" }).click();
    await screen.getByLabelText(/^name/i).fill("Grace");
    await screen.getByRole("button", { name: "Save" }).click();

    await expect
      .element(screen.getByRole("dialog", { name: "Edit tag" }))
      .not.toBeInTheDocument();

    await screen.getByRole("button", { name: "Open edit sheet" }).click();
    await expect.element(screen.getByLabelText(/^name/i)).toHaveValue("Grace");
  });

  it("keeps the sheet open and shows the error when the save fails", async () => {
    const screen = await render(
      <SheetHarness
        dataProvider={{
          update: async () => {
            throw new Error("Save failed");
          },
        }}
      />,
    );

    await screen.getByRole("button", { name: "Open edit sheet" }).click();
    const sheet = screen.getByRole("dialog", { name: "Edit tag" });
    await sheet.getByLabelText(/^name/i).fill("Grace");
    await sheet.getByRole("button", { name: "Save" }).click();

    await expect
      .element(sheet.getByRole("alert"))
      .toHaveTextContent("Save failed");
    await expect.element(sheet).toBeVisible();
  });
});

describe("EditSheet from the contact list", () => {
  it("updates the row and closes when the contact is saved", async () => {
    const screen = await render(<ContactListHarness />);

    await expect.element(screen.getByText("Ada Lovelace")).toBeVisible();
    await screen
      .getByRole("button", { name: "Edit contact Ada Lovelace" })
      .click();

    const sheet = screen.getByRole("dialog", { name: "Edit contact" });
    await expect.element(sheet).toBeVisible();
    await sheet.getByLabelText(/first name/i).fill("Grace");
    await sheet.getByRole("button", { name: "Save" }).click();

    await expect.element(sheet).not.toBeInTheDocument();
    await expect.element(screen.getByText("Grace Lovelace")).toBeVisible();
  });
});

describe("EditSheet from the deal list", () => {
  it("opens the deal sheet without opening the deal or changing the address", async () => {
    const screen = await render(<DealCardHarness />);

    await screen.getByRole("button", { name: "Edit deal Acme deal" }).click();

    await expect
      .element(screen.getByRole("dialog", { name: "Edit deal" }))
      .toBeVisible();
    await expect.element(screen.getByTestId("location")).toHaveTextContent("/");
  });
});
