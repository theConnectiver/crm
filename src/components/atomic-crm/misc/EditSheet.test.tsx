import { useState } from "react";
import { ResourceContextProvider } from "ra-core";
import { useLocation } from "react-router";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { beforeAll, describe, expect, it } from "vitest";

import { TextInput } from "@/components/admin/text-input";
import {
  buildCompany,
  buildContact,
  buildDeal,
  StoryWrapper,
} from "@/test/StoryWrapper";
import { ContactList } from "../contacts/ContactList";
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

const contactData = {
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

const SheetHarness = ({
  dataProvider,
}: {
  dataProvider?: DataProviderOverrides;
}) => {
  const [open, setOpen] = useState(false);

  return (
    <StoryWrapper
      data={contactData}
      dataProvider={dataProvider}
      initialEntries={["/contacts"]}
    >
      <ResourceContextProvider value="contacts">
        <button type="button" onClick={() => setOpen(true)}>
          Open edit sheet
        </button>
        {open ? (
          <EditSheet
            resource="contacts"
            id={1}
            open={open}
            onOpenChange={setOpen}
            redirect={false}
            title="Edit contact"
          >
            <TextInput source="first_name" />
          </EditSheet>
        ) : null}
        <LocationProbe />
      </ResourceContextProvider>
    </StoryWrapper>
  );
};

const ContactListHarness = () => (
  <StoryWrapper data={contactData} initialEntries={["/contacts"]}>
    <ResourceContextProvider value="contacts">
      <ContactList />
      <LocationProbe />
    </ResourceContextProvider>
  </StoryWrapper>
);

const DealCardHarness = () => (
  <StoryWrapper
    data={{
      companies: [buildCompany({ id: 1, name: "Acme" })],
      deals: [buildDeal({ id: 1, name: "Acme deal" })],
    }}
    initialEntries={["/deals"]}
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
      .element(screen.getByRole("dialog", { name: "Edit contact" }))
      .toBeVisible();
    await expect
      .element(screen.getByTestId("location"))
      .toHaveTextContent("/contacts");
  });

  it("closes with Escape and gives the focus back to the trigger", async () => {
    const screen = await render(<SheetHarness />);
    const trigger = screen.getByRole("button", { name: "Open edit sheet" });

    await trigger.click();
    await expect
      .element(screen.getByRole("dialog", { name: "Edit contact" }))
      .toBeVisible();

    await userEvent.keyboard("{Escape}");

    await expect
      .element(screen.getByRole("dialog", { name: "Edit contact" }))
      .not.toBeInTheDocument();
    await expect.poll(() => document.activeElement).toBe(trigger.element());
  });

  it("asks before discarding unsaved changes, and Cancel keeps the sheet open", async () => {
    const screen = await render(<SheetHarness />);

    await screen.getByRole("button", { name: "Open edit sheet" }).click();
    await screen.getByLabelText(/first name/i).fill("Grace");
    await screen.getByRole("button", { name: "Close" }).click();

    await expect
      .element(screen.getByRole("alertdialog", { name: "Unsaved changes" }))
      .toBeVisible();
    await expect
      .element(screen.getByRole("dialog", { name: "Edit contact" }))
      .toBeVisible();

    await screen.getByRole("button", { name: "Cancel" }).click();

    await expect
      .element(screen.getByRole("alertdialog", { name: "Unsaved changes" }))
      .not.toBeInTheDocument();
    await expect
      .element(screen.getByRole("dialog", { name: "Edit contact" }))
      .toBeVisible();
  });

  it("saves and closes the sheet", async () => {
    const screen = await render(<SheetHarness />);

    await screen.getByRole("button", { name: "Open edit sheet" }).click();
    await screen.getByLabelText(/first name/i).fill("Grace");
    await screen.getByRole("button", { name: "Save" }).click();

    await expect
      .element(screen.getByRole("dialog", { name: "Edit contact" }))
      .not.toBeInTheDocument();

    await screen.getByRole("button", { name: "Open edit sheet" }).click();
    await expect
      .element(screen.getByLabelText(/first name/i))
      .toHaveValue("Grace");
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
    const sheet = screen.getByRole("dialog", { name: "Edit contact" });
    await sheet.getByLabelText(/first name/i).fill("Grace");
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
    await expect
      .element(screen.getByTestId("location"))
      .toHaveTextContent("/contacts");
  });
});

describe("EditSheet from the deal list", () => {
  it("opens the deal sheet without opening the deal or changing the address", async () => {
    const screen = await render(<DealCardHarness />);

    await screen
      .getByRole("button", { name: "Edit deal Acme deal" })
      .click();

    await expect
      .element(screen.getByRole("dialog", { name: "Edit deal" }))
      .toBeVisible();
    await expect
      .element(screen.getByTestId("location"))
      .toHaveTextContent("/deals");
  });
});
