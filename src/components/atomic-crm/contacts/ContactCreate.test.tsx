import { render } from "vitest-browser-react";

import { ContactCreateBasic } from "./ContactCreate.stories";
import { page } from "vitest/browser";
import { StoryWrapper, buildContact } from "@/test/StoryWrapper";
import { ContactCreate } from "./ContactCreate";

describe("ContactCreate", () => {
  beforeAll(() => {
    page.viewport(1600, 900);
  });
  it("titles the page with a level 1 heading (D08)", async () => {
    const screen = await render(<ContactCreateBasic />);

    await expect
      .element(screen.getByRole("heading", { level: 1, name: "New Contact" }))
      .toBeVisible();
  });

  it("names the e-mail and phone fields, their type lists and each remove button (A07)", async () => {
    const screen = await render(<ContactCreateBasic />);

    await expect
      .element(screen.getByRole("textbox", { name: "E-mail address" }))
      .toBeVisible();
    await expect
      .element(screen.getByRole("textbox", { name: "Phone number" }))
      .toBeVisible();
    await expect
      .element(screen.getByRole("button", { name: "Remove e-mail address 1" }))
      .toBeVisible();
    await expect
      .element(screen.getByRole("button", { name: "Remove phone number 1" }))
      .toBeVisible();
    await expect
      .element(screen.getByRole("combobox", { name: "Type" }).first())
      .toBeVisible();
    await expect
      .poll(() => screen.getByRole("combobox", { name: "Type" }).all().length)
      .toBe(2);
  });

  it("offers one Company field, with no Organization field and no explanation under it (UI-27)", async () => {
    const screen = await render(<ContactCreateBasic />);

    await expect
      .element(screen.getByRole("combobox", { name: "Company" }))
      .toBeVisible();
    await expect
      .element(screen.getByRole("combobox", { name: "Organization" }))
      .not.toBeInTheDocument();
    await expect
      .element(screen.getByText(/sets who can open this record/))
      .not.toBeInTheDocument();
  });

  it("saves the organisation of the chosen company without asking for it (UI-27)", async () => {
    const saved: Record<string, unknown>[] = [];
    const screen = await render(
      <StoryWrapper
        initialEntries={["/contacts/create"]}
        data={{
          contacts: [buildContact({ id: 1 })] as any,
          companies: [{ id: 5, name: "Acme", organization_id: 7 }] as any,
        }}
        dataProvider={{
          create: async (resource: string, params: any) => {
            const record = { id: 99, ...params.data };
            if (resource === "contacts") saved.push(record);
            return { data: record };
          },
        }}
        silent
      >
        <ContactCreate />
      </StoryWrapper>,
    );

    await screen.getByLabelText(/first name/i).fill("Ada");
    await screen.getByLabelText(/last name/i).fill("Lovelace");
    await screen.getByRole("combobox", { name: "Company" }).click();
    await screen.getByRole("option", { name: "Acme" }).click();
    await screen.getByRole("button", { name: /^save$/i }).click();

    await expect
      .poll(() => saved.find((r) => r.last_name === "Lovelace"))
      .toMatchObject({ company_id: 5, organization_id: 7 });
  });

  it("stacks the two columns and never scrolls sideways in a narrow box (U25)", async () => {
    const screen = await render(
      <div style={{ width: 500 }}>
        <ContactCreateBasic />
      </div>,
    );

    await expect
      .element(screen.getByRole("heading", { name: "Personal info" }))
      .toBeVisible();
    const heading = (name: string) =>
      screen.getByRole("heading", { name }).element().getBoundingClientRect();
    await expect
      .poll(() => heading("Personal info").top)
      .toBeGreaterThan(heading("Identity").bottom);
    const root = document.documentElement;
    expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth);
  });

  it("shows empty email and phone placeholder inputs", async () => {
    const screen = await render(<ContactCreateBasic />);

    await expect.element(screen.getByPlaceholder("Email")).toBeInTheDocument();
    await expect
      .element(screen.getByPlaceholder("Phone number"))
      .toBeInTheDocument();
  });

  it("does not submit empty email and phone entries", async () => {
    const createMock = vi
      .fn()
      .mockImplementation(async (resource: string, params: any) => {
        if (resource === "contacts") {
          return { data: { id: 1, ...params.data } as any };
        }
      });

    const screen = await render(
      <ContactCreateBasic silent dataProvider={{ create: createMock }} />,
    );

    await expect.element(screen.getByPlaceholder("Email")).toBeInTheDocument();

    // Fill required fields only
    await screen.getByLabelText(/first name/i).fill("Ada");
    await screen.getByLabelText(/last name/i).fill("Lovelace");

    await screen.getByRole("button", { name: /^save$/i }).click();

    await expect
      .poll(() => screen.getByText("Element created"))
      .toBeInTheDocument();
    await screen.getByLabelText("Fermer la notification").click();

    await expect(createMock).toBeCalledTimes(1);

    await expect(createMock).toBeCalledWith(
      expect.anything(),
      expect.objectContaining({
        data: expect.objectContaining({
          email_jsonb: null,
          phone_jsonb: null,
        }),
      }),
    );
  });

  it("submits only filled email and phone entries, stripping empty ones", async () => {
    const createMock = vi.fn().mockResolvedValue({ data: {} });
    const screen = await render(
      <ContactCreateBasic
        dataProvider={{
          create: createMock,
        }}
        silent
      />,
    );

    await expect.element(screen.getByPlaceholder("Email")).toBeInTheDocument();

    // Fill required fields
    await screen.getByLabelText(/first name/i).fill("Ada");
    await screen.getByLabelText(/last name/i).fill("Lovelace");

    // Fill email but leave phone empty
    await screen.getByPlaceholder("Email").fill("ada@example.com");

    await screen.getByRole("button", { name: /^save$/i }).click();

    await expect.poll(() => createMock).toBeCalledTimes(1);

    expect(createMock).toBeCalledWith(
      expect.anything(),
      expect.objectContaining({
        data: expect.objectContaining({
          email_jsonb: [{ email: "ada@example.com", type: "Work" }],
          phone_jsonb: null,
        }),
      }),
    );
  });

  it("submits both email and phone when filled", async () => {
    const createMock = vi.fn().mockResolvedValue({ data: {} });

    const screen = await render(
      <ContactCreateBasic
        silent
        dataProvider={{
          create: createMock,
        }}
      />,
    );

    await expect.element(screen.getByPlaceholder("Email")).toBeInTheDocument();

    // Fill required fields
    await screen.getByLabelText(/first name/i).fill("Ada");
    await screen.getByLabelText(/last name/i).fill("Lovelace");

    // Fill both email and phone
    await screen.getByPlaceholder("Email").fill("ada@example.com");
    await screen.getByPlaceholder("Phone number").fill("+1234567890");

    await screen.getByRole("button", { name: /^save$/i }).click();

    await expect.poll(() => createMock).toBeCalledTimes(1);

    expect(createMock).toBeCalledWith(
      expect.anything(),
      expect.objectContaining({
        data: expect.objectContaining({
          email_jsonb: [{ email: "ada@example.com", type: "Work" }],
          phone_jsonb: [{ number: "+1234567890", type: "Work" }],
        }),
      }),
    );
  });
});
