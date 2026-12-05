import { render } from "vitest-browser-react";
import {
  ContactEditBasic,
  ContactEditWithEmailsAndPhones,
} from "./ContactEdit.stories";
import {
  ContactEditBasic as ContactEditMobileBasic,
  ContactEditWithEmailsAndPhones as ContactEditMobileWithEmailsAndPhones,
} from "./ContactEdit.mobile.stories";
import { page } from "vitest/browser";
import { Route, Routes } from "react-router";
import { ContactEdit } from "./ContactEdit";
import { StoryWrapper, buildCompany, buildContact } from "@/test/StoryWrapper";

describe("ContactEdit", () => {
  describe("desktop", () => {
    beforeAll(() => {
      page.viewport(1600, 900);
    });

    it("shows empty email and phone inputs when the contact has none", async () => {
      const screen = await render(<ContactEditBasic silent />);

      // The form should display one empty email placeholder input
      await expect
        .element(screen.getByPlaceholder("Email"))
        .toBeInTheDocument();

      // The form should display one empty phone placeholder input
      await expect
        .element(screen.getByPlaceholder("Phone number"))
        .toBeInTheDocument();
    });

    it("does not submit empty email and phone entries", async () => {
      const updateMock = vi.fn().mockResolvedValue({ data: {} });
      const screen = await render(
        <ContactEditBasic
          silent
          dataProvider={{
            update: updateMock,
          }}
        />,
      );

      // Wait for the form to load
      await expect
        .element(screen.getByPlaceholder("Email"))
        .toBeInTheDocument();

      // Submit without filling anything
      await screen.getByRole("button", { name: /^save$/i }).click();
      await expect
        .poll(() => screen.getByText("Element updated"))
        .toBeInTheDocument();

      await screen.getByLabelText("Fermer la notification").click();

      // Verify the transform cleaned up the empty arrays
      expect(updateMock).toBeCalledTimes(1);
      expect(updateMock).toBeCalledWith(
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
      const updateMock = vi.fn().mockResolvedValue({ data: {} });

      const screen = await render(
        <ContactEditBasic
          dataProvider={{
            update: updateMock,
          }}
          silent
        />,
      );

      // Wait for the form to load and fill in the email
      const emailInput = screen.getByPlaceholder("Email");
      await expect.element(emailInput).toBeInTheDocument();
      await emailInput.fill("ada@example.com");

      // Leave the phone input empty and submit
      await screen.getByRole("button", { name: /^save$/i }).click();
      await expect
        .poll(() => screen.getByText("Element updated"))
        .toBeInTheDocument();

      await screen.getByLabelText("Fermer la notification").click();

      // Wait for the update call to complete
      await expect.poll(() => updateMock.mock.calls.length).toBe(1);

      expect(updateMock).toBeCalledTimes(1);

      expect(updateMock).toBeCalledWith(
        expect.anything(),
        expect.objectContaining({
          data: expect.objectContaining({
            email_jsonb: [{ email: "ada@example.com", type: "Work" }],
            phone_jsonb: null,
          }),
        }),
      );
    });

    it("shows an error and no success message when Stalwart refuses the save", async () => {
      const updateMock = vi
        .fn()
        .mockRejectedValue(new Error("Stalwart is unavailable (unreachable)."));
      const screen = await render(
        <ContactEditBasic dataProvider={{ update: updateMock }} />,
      );
      const emailInput = screen.getByPlaceholder("Email");
      await expect.element(emailInput).toBeInTheDocument();
      await emailInput.fill("ada@example.com");

      await screen.getByRole("button", { name: /^save$/i }).click();

      await expect
        .element(screen.getByText("Stalwart is unavailable (unreachable)."))
        .toBeVisible();
      expect(screen.getByText("Element updated").query()).toBeNull();
    });

    it("preserves existing email and phone entries on edit", async () => {
      const updateMock = vi.fn().mockResolvedValue({ data: {} });
      const screen = await render(
        <ContactEditWithEmailsAndPhones
          silent
          dataProvider={{ update: updateMock }}
        />,
      );

      // Wait for existing values to appear
      const emailInput = screen.getByPlaceholder("Email");
      await expect.element(emailInput).toHaveValue("ada@example.com");

      const phoneInput = screen.getByPlaceholder("Phone number");
      await expect.element(phoneInput).toHaveValue("0123456789");

      // Submit without changes
      await screen.getByRole("button", { name: /^save$/i }).click();
      await expect
        .poll(() => screen.getByText("Element updated"))
        .toBeInTheDocument();

      await screen.getByLabelText("Fermer la notification").click();

      // Wait for the update call to complete
      expect(updateMock).toBeCalledTimes(1);

      // Verify existing data is preserved through the transform
      expect(updateMock).toBeCalledWith(
        expect.anything(),
        expect.objectContaining({
          data: expect.objectContaining({
            email_jsonb: [{ email: "ada@example.com", type: "Work" }],
            phone_jsonb: [{ number: "0123456789", type: "Work" }],
          }),
        }),
      );
    });

    it("clears the email type from the keyboard and with the mouse", async () => {
      // Arrange: the email type select holds "Work", so its clear button is shown.
      const screen = await render(<ContactEditWithEmailsAndPhones silent />);
      await expect
        .element(screen.getByPlaceholder("Email"))
        .toHaveValue("ada@example.com");
      const clearButton = screen
        .getByRole("button", { name: "Clear value" })
        .first();
      await expect.element(clearButton).toBeInTheDocument();

      // Assert: it is a real button, reachable with a keyboard. It used to be a
      // div[role=button] nested inside the trigger, which no Tab could reach.
      const element = clearButton.element() as HTMLElement;
      expect(element.tagName).toBe("BUTTON");
      element.focus();
      expect(document.activeElement).toBe(element);

      // Act & assert: pressing it clears the value, so the button goes away with
      // it. While it sat inside the trigger, Base UI opened the select on the
      // mousedown and the popup swallowed the rest of the gesture instead.
      await clearButton.click();
      // assert on the element, not the locator: the phone row has a clear button
      // of its own, which the locator would resolve to once this one is gone.
      await expect.poll(() => element.isConnected).toBe(false);
      expect(document.querySelector('[data-slot="select-content"]')).toBeNull();
    });

    it("keeps the contact's organisation when the company is left untouched (UI-27)", async () => {
      const saved: Record<string, unknown>[] = [];
      const contact = {
        ...buildContact({ id: 1, company_id: 5 }),
        organization_id: 7,
      };
      const acme = {
        ...buildCompany({ id: 5, name: "Acme" }),
        organization_id: 9,
      };
      const screen = await render(
        <StoryWrapper
          initialEntries={["/contacts/1"]}
          data={{ contacts: [contact], companies: [acme] }}
          dataProvider={{
            update: async (
              resource: string,
              params: { data: Record<string, unknown> },
            ) => {
              if (resource === "contacts") saved.push(params.data);
              return { data: params.data as never };
            },
          }}
          silent
        >
          <Routes>
            <Route path="/contacts/:id" element={<ContactEdit />} />
          </Routes>
        </StoryWrapper>,
      );

      await expect
        .element(screen.getByLabelText(/last name/i))
        .toHaveValue("Lovelace");
      await screen.getByLabelText(/last name/i).fill("Byron");
      await screen.getByRole("button", { name: /^save$/i }).click();

      await expect
        .poll(() => saved.find((r) => r.last_name === "Byron"))
        .toMatchObject({ company_id: 5, organization_id: 7 });
    });

    it("keeps the contact's organisation when the chosen company has none (UI-27)", async () => {
      const saved: Record<string, unknown>[] = [];
      const contact = {
        ...buildContact({ id: 1, company_id: null }),
        organization_id: 7,
      };
      const acme = {
        ...buildCompany({ id: 5, name: "Acme" }),
        organization_id: 9,
      };
      const freelance = {
        ...buildCompany({ id: 6, name: "Freelance" }),
        organization_id: null,
      };
      const screen = await render(
        <StoryWrapper
          initialEntries={["/contacts/1"]}
          data={{ contacts: [contact], companies: [acme, freelance] }}
          dataProvider={{
            update: async (
              resource: string,
              params: { data: Record<string, unknown> },
            ) => {
              if (resource === "contacts") saved.push(params.data);
              return { data: params.data as never };
            },
          }}
          silent
        >
          <Routes>
            <Route path="/contacts/:id" element={<ContactEdit />} />
          </Routes>
        </StoryWrapper>,
      );

      await screen.getByRole("combobox", { name: "Company" }).click();
      await screen.getByRole("option", { name: "Freelance" }).click();
      await screen.getByRole("button", { name: /^save$/i }).click();

      await expect
        .poll(() => saved.find((r) => r.company_id === 6))
        .toMatchObject({ company_id: 6, organization_id: 7 });
    });
  });
  describe("mobile", () => {
    beforeAll(() => {
      page.viewport(375, 667);
    });

    it("shows empty email and phone inputs when the contact has none on mobile", async () => {
      const screen = await render(<ContactEditMobileBasic silent />);

      await screen.getByRole("button", { name: "More actions" }).click();
      await screen.getByRole("menuitem", { name: "Edit" }).click();
      // The form should display one empty email placeholder input
      await expect
        .element(screen.getByPlaceholder("Email"))
        .toBeInTheDocument();

      // The form should display one empty phone placeholder input
      await expect
        .element(screen.getByPlaceholder("Phone number"))
        .toBeInTheDocument();
    });

    it("does not submit empty email and phone entries on mobile", async () => {
      const updateMock = vi.fn().mockResolvedValue({ data: {} });
      const screen = await render(
        <ContactEditMobileBasic
          silent
          dataProvider={{
            update: updateMock,
          }}
        />,
      );
      await screen.getByRole("button", { name: "More actions" }).click();
      await screen.getByRole("menuitem", { name: "Edit" }).click();

      // Wait for the form to load
      await expect
        .element(screen.getByPlaceholder("Email"))
        .toBeInTheDocument();

      // Submit without filling anything
      await screen.getByRole("button", { name: /^save$/i }).click();
      await expect.poll(() => updateMock.mock.calls.length).toBe(1);

      // Verify the transform cleaned up the empty arrays
      expect(updateMock).toBeCalledWith(
        expect.anything(),
        expect.objectContaining({
          data: expect.objectContaining({
            email_jsonb: null,
            phone_jsonb: null,
          }),
        }),
      );
    });

    it("submits only filled email and phone entries, stripping empty ones on mobile", async () => {
      const updateMock = vi.fn().mockResolvedValue({ data: {} });

      const screen = await render(
        <ContactEditMobileBasic
          dataProvider={{
            update: updateMock,
          }}
          silent
        />,
      );
      await screen.getByRole("button", { name: "More actions" }).click();
      await screen.getByRole("menuitem", { name: "Edit" }).click();

      // Wait for the edit sheet form to render before interacting
      const emailInput = screen.getByPlaceholder("Email");
      await expect.element(emailInput).toBeInTheDocument();
      await emailInput.fill("ada@example.com");

      // Leave the phone input empty and submit
      await screen.getByRole("button", { name: /^save$/i }).click();
      await expect.poll(() => updateMock.mock.calls.length).toBe(1);

      expect(updateMock).toBeCalledWith(
        expect.anything(),
        expect.objectContaining({
          data: expect.objectContaining({
            email_jsonb: [{ email: "ada@example.com", type: "Work" }],
            phone_jsonb: null,
          }),
        }),
      );
    });

    it("preserves existing email and phone entries on edit on mobile", async () => {
      const updateMock = vi.fn().mockResolvedValue({ data: {} });
      const screen = await render(
        <ContactEditMobileWithEmailsAndPhones
          silent
          dataProvider={{ update: updateMock }}
        />,
      );
      await screen.getByRole("button", { name: "More actions" }).click();
      await screen.getByRole("menuitem", { name: "Edit" }).click();

      // Wait for existing values to appear
      const emailInput = screen.getByPlaceholder("Email");
      await expect.element(emailInput).toHaveValue("ada@example.com");

      const phoneInput = screen.getByPlaceholder("Phone number");
      await expect.element(phoneInput).toHaveValue("0123456789");

      // Submit without changes
      await screen.getByRole("button", { name: /^save$/i }).click();
      await expect.poll(() => updateMock.mock.calls.length).toBe(1);

      // Verify existing data is preserved through the transform
      expect(updateMock).toBeCalledWith(
        expect.anything(),
        expect.objectContaining({
          data: expect.objectContaining({
            email_jsonb: [{ email: "ada@example.com", type: "Work" }],
            phone_jsonb: [{ number: "0123456789", type: "Work" }],
          }),
        }),
      );
    });
  });
});
