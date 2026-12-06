import { render } from "vitest-browser-react";
import { page, userEvent } from "vitest/browser";
import { vi } from "vitest";
import type { ReactElement } from "react";
import { StoryWrapper, buildDeal } from "@/test/StoryWrapper";
import { i18nProvider as frenchProvider } from "@/components/atomic-crm/providers/commons/i18nProvider";

import { AppointmentEditor } from "./AppointmentEditor";
import type { Appointment, AppointmentsApi } from "./appointmentsApi";
import type { ComposeApi, Suggestion } from "../../mail/compose/composeApi";

const existing: Appointment = {
  uid: "u1@crm",
  accountId: "acc-a",
  contactId: 4,
  dealId: null,
  title: "Kick-off",
  start: "2026-12-01T09:00:00Z",
  end: "2026-12-01T10:00:00Z",
  location: null,
  description: null,
  status: "confirmed",
  organizer: "a@example.test",
  participants: [
    {
      email: "b@example.test",
      name: "Bea",
      status: "accepted",
      internal: true,
    },
    {
      email: "x@outside.test",
      name: null,
      status: "needs-action",
      internal: false,
    },
  ],
};

const ada: Suggestion = {
  contactId: 7,
  name: "Ada Lovelace",
  email: "ada@example.test",
};

const fakeApi = (overrides: Partial<AppointmentsApi> = {}) =>
  ({
    create: vi.fn(async (_a, input) => ({
      ...existing,
      ...input,
      uid: "new@crm",
    })),
    update: vi.fn(async () => existing),
    cancel: vi.fn(async () => ({ ...existing, status: "cancelled" as const })),
    get: vi.fn(),
    list: vi.fn(),
    ...overrides,
  }) as unknown as AppointmentsApi;

const fakeCompose = (found: Suggestion[] = []) =>
  ({ suggest: vi.fn(async () => found) }) as Pick<ComposeApi, "suggest">;

const deals = [
  buildDeal({ id: 3, name: "Refonte site" }),
  buildDeal({
    id: 4,
    name: "Ancienne affaire",
    archived_at: "2025-01-01T00:00:00.000Z",
  }),
];

const view = (ui: ReactElement) =>
  render(
    <StoryWrapper i18nProvider={frenchProvider} data={{ deals }}>
      {ui}
    </StoryWrapper>,
  );

describe("AppointmentEditor", () => {
  it("creates an event linked to the contact with the invited addresses", async () => {
    const api = fakeApi();
    const onSaved = vi.fn();
    await view(
      <AppointmentEditor
        accountId="acc-a"
        contactId={4}
        defaultParticipants={["ada@example.test"]}
        api={api}
        composeApi={fakeCompose()}
        onSaved={onSaved}
      />,
    );

    await page.getByLabelText("Titre").fill("Point projet");
    await page.getByLabelText("Début").fill("2026-12-01T09:00");
    await page.getByLabelText("Fin").fill("2026-12-01T10:00");
    await page.getByRole("button", { name: "Créer l'événement" }).click();

    await vi.waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(api.create).toHaveBeenCalledWith(
      "acc-a",
      expect.objectContaining({
        title: "Point projet",
        contactId: 4,
        participants: [{ email: "ada@example.test" }],
      }),
    );
  });

  it("suggests contacts while typing and invites the one chosen, with its name", async () => {
    const api = fakeApi();
    const onSaved = vi.fn();
    await view(
      <AppointmentEditor
        accountId="acc-a"
        api={api}
        composeApi={fakeCompose([ada])}
        onSaved={onSaved}
      />,
    );

    await page.getByRole("combobox", { name: "Invités" }).fill("ada");
    await page
      .getByRole("option", { name: "Ada Lovelace <ada@example.test>" })
      .click();
    await page.getByLabelText("Titre").fill("Point projet");
    await page.getByLabelText("Début").fill("2026-12-01T09:00");
    await page.getByLabelText("Fin").fill("2026-12-01T10:00");
    await page.getByRole("button", { name: "Créer l'événement" }).click();

    await vi.waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(api.create).toHaveBeenCalledWith(
      "acc-a",
      expect.objectContaining({
        participants: [{ email: "ada@example.test", name: "Ada Lovelace" }],
      }),
    );
  });

  it("shows a guest who is a contact as a chip linking to the contact record", async () => {
    await view(
      <AppointmentEditor
        accountId="acc-a"
        defaultParticipants={["ada@example.test", "x@outside.test"]}
        api={fakeApi()}
        composeApi={fakeCompose([ada])}
      />,
    );

    await expect
      .element(page.getByRole("link", { name: /ada@example\.test/ }))
      .toHaveAttribute("href", expect.stringContaining("/contacts/7/show"));
    await expect
      .element(page.getByRole("link", { name: /x@outside\.test/ }))
      .not.toBeInTheDocument();
  });

  it("links a new event to the deal chosen in the form and never offers an archived deal", async () => {
    const api = fakeApi();
    const onSaved = vi.fn();
    await view(
      <AppointmentEditor
        accountId="acc-a"
        api={api}
        composeApi={fakeCompose()}
        onSaved={onSaved}
      />,
    );

    await expect
      .element(page.getByRole("option", { name: "Refonte site" }))
      .toBeInTheDocument();
    await expect
      .element(page.getByRole("option", { name: "Ancienne affaire" }))
      .not.toBeInTheDocument();
    await page.getByLabelText("Affaire").selectOptions("3");
    await page.getByLabelText("Titre").fill("Point projet");
    await page.getByLabelText("Début").fill("2026-12-01T09:00");
    await page.getByLabelText("Fin").fill("2026-12-01T10:00");
    await page.getByRole("button", { name: "Créer l'événement" }).click();

    await vi.waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(api.create).toHaveBeenCalledWith(
      "acc-a",
      expect.objectContaining({ dealId: 3 }),
    );
  });

  it("sends no deal when none is chosen", async () => {
    const api = fakeApi();
    const onSaved = vi.fn();
    await view(
      <AppointmentEditor
        accountId="acc-a"
        api={api}
        composeApi={fakeCompose()}
        onSaved={onSaved}
      />,
    );

    await page.getByLabelText("Titre").fill("Point projet");
    await page.getByLabelText("Début").fill("2026-12-01T09:00");
    await page.getByLabelText("Fin").fill("2026-12-01T10:00");
    await page.getByRole("button", { name: "Créer l'événement" }).click();

    await vi.waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(vi.mocked(api.create).mock.calls[0]![1].dealId).toBeUndefined();
  });

  it("starts on the deal it is opened from", async () => {
    await view(
      <AppointmentEditor
        accountId="acc-a"
        dealId={3}
        api={fakeApi()}
        composeApi={fakeCompose()}
      />,
    );

    await expect.element(page.getByLabelText("Affaire")).toHaveValue("3");
  });

  it("shows the deal of a saved event as a link, not as a choice", async () => {
    await view(
      <AppointmentEditor
        accountId="acc-a"
        appointment={{ ...existing, dealId: 3 }}
        api={fakeApi()}
        composeApi={fakeCompose()}
      />,
    );

    await expect
      .element(page.getByRole("link", { name: "Refonte site" }))
      .toHaveAttribute("href", expect.stringContaining("/deals/3/show"));
    await expect
      .element(page.getByRole("option", { name: "Aucune affaire" }))
      .not.toBeInTheDocument();
  });

  it("shows what is wrong and sends nothing when the end is before the start", async () => {
    const api = fakeApi();
    const screen = await view(
      <AppointmentEditor
        accountId="acc-a"
        api={api}
        composeApi={fakeCompose()}
      />,
    );

    await page.getByLabelText("Titre").fill("Point");
    await page.getByLabelText("Début").fill("2026-12-01T10:00");
    await page.getByLabelText("Fin").fill("2026-12-01T09:00");
    await page.getByRole("button", { name: "Créer l'événement" }).click();

    await expect
      .element(screen.getByRole("alert"))
      .toHaveTextContent("La fin doit être après le début.");
    expect(api.create).not.toHaveBeenCalled();
  });

  it("shows each invitee's answer and cancels without asking again", async () => {
    const api = fakeApi();
    const onSaved = vi.fn();
    const screen = await view(
      <AppointmentEditor
        accountId="acc-a"
        appointment={existing}
        api={api}
        composeApi={fakeCompose()}
        onSaved={onSaved}
      />,
    );

    await expect.element(screen.getByText("Accepté")).toBeVisible();
    await expect.element(screen.getByText("Sans réponse")).toBeVisible();
    await page.getByRole("button", { name: "Annuler l'événement" }).click();

    await vi.waitFor(() =>
      expect(onSaved).toHaveBeenCalledWith(
        expect.objectContaining({ status: "cancelled" }),
      ),
    );
    expect(api.cancel).toHaveBeenCalledWith("acc-a", "u1@crm");
  });

  it("shows the server's message when saving fails", async () => {
    const api = fakeApi({
      update: vi.fn(async () => {
        throw new Error("The appointment changed meanwhile. Try again.");
      }),
    });
    const screen = await view(
      <AppointmentEditor
        accountId="acc-a"
        appointment={existing}
        api={api}
        composeApi={fakeCompose()}
      />,
    );

    await page.getByRole("button", { name: "Enregistrer" }).click();

    await expect
      .element(screen.getByRole("alert"))
      .toHaveTextContent("The appointment changed meanwhile. Try again.");
  });

  it("moves the focus to the field in error and ties the message to it", async () => {
    const api = fakeApi();
    const screen = await view(
      <AppointmentEditor
        accountId="acc-a"
        api={api}
        composeApi={fakeCompose()}
      />,
    );
    const title = page.getByLabelText("Titre");
    await expect.element(title).toHaveAttribute("aria-required", "true");

    await page.getByRole("button", { name: "Créer l'événement" }).click();

    const alert = screen.getByRole("alert");
    await expect.element(alert).toHaveTextContent("Indiquez un titre.");
    await expect.element(title).toHaveAttribute("aria-invalid", "true");
    await expect
      .element(title)
      .toHaveAttribute("aria-describedby", alert.element().id);
    expect(document.activeElement).toBe(title.element());
    expect(api.create).not.toHaveBeenCalled();
  });

  it("moves the focus to the invitees input and marks it invalid when a guest is refused", async () => {
    const api = fakeApi();
    const screen = await view(
      <AppointmentEditor
        accountId="acc-a"
        api={api}
        composeApi={fakeCompose()}
        defaultParticipants={["nope"]}
      />,
    );
    await page.getByLabelText("Titre").fill("Point");
    await page.getByLabelText("Début").fill("2026-12-01T09:00");
    await page.getByLabelText("Fin").fill("2026-12-01T10:00");

    await page.getByRole("button", { name: "Créer l'événement" }).click();

    const alert = screen.getByRole("alert");
    await expect.element(alert).toHaveTextContent("Adresse invalide : nope");
    const invitees = page.getByRole("combobox", { name: "Invités" });
    await expect.element(invitees).toHaveAttribute("aria-invalid", "true");
    await expect
      .element(invitees)
      .toHaveAttribute("aria-describedby", alert.element().id);
    expect(document.activeElement).toBe(invitees.element());
    expect(api.create).not.toHaveBeenCalled();
  });

  it("points at the end field when it is before the start", async () => {
    const screen = await view(
      <AppointmentEditor
        accountId="acc-a"
        api={fakeApi()}
        composeApi={fakeCompose()}
      />,
    );
    await page.getByLabelText("Titre").fill("Point");
    await page.getByLabelText("Début").fill("2026-12-01T10:00");
    await page.getByLabelText("Fin").fill("2026-12-01T09:00");
    await page.getByRole("button", { name: "Créer l'événement" }).click();

    await expect
      .element(screen.getByRole("alert"))
      .toHaveTextContent("La fin doit être après le début.");
    expect(document.activeElement).toBe(page.getByLabelText("Fin").element());
  });

  it("writes every text of the form in French, with no 'rendez-vous'", async () => {
    const screen = await view(
      <AppointmentEditor
        accountId="acc-a"
        appointment={existing}
        api={fakeApi()}
        composeApi={fakeCompose()}
      />,
    );

    for (const label of ["Titre", "Début", "Fin", "Lieu"]) {
      await expect
        .element(page.getByRole("textbox", { name: new RegExp(`^${label}`) }))
        .toBeVisible();
    }
    await expect
      .element(page.getByRole("combobox", { name: "Invités" }))
      .toBeVisible();
    await expect.element(screen.getByText("Réponses")).toBeVisible();
    await expect.element(screen.getByText(/Tapez un nom/)).toBeVisible();
    await expect
      .element(page.getByRole("button", { name: "Annuler l'événement" }))
      .toBeVisible();
    expect(document.body.textContent).not.toMatch(/rendez-vous/i);
  });

  it("says an event is cancelled and locks its form", async () => {
    const screen = await view(
      <AppointmentEditor
        accountId="acc-a"
        appointment={{ ...existing, status: "cancelled" }}
        api={fakeApi()}
        composeApi={fakeCompose()}
      />,
    );
    await expect
      .element(screen.getByText("Cet événement est annulé."))
      .toBeVisible();
    await expect
      .element(page.getByRole("combobox", { name: "Invités" }))
      .toBeDisabled();
  });

  it("refuses a typed text that is not an address and invites nobody for it", async () => {
    const api = fakeApi();
    const screen = await view(
      <AppointmentEditor
        accountId="acc-a"
        api={api}
        composeApi={fakeCompose()}
      />,
    );
    await page.getByLabelText("Titre").fill("Point");
    await page.getByLabelText("Début").fill("2026-12-01T09:00");
    await page.getByLabelText("Fin").fill("2026-12-01T10:00");
    await page.getByRole("combobox", { name: "Invités" }).fill("nope");
    await userEvent.keyboard("{Enter}");

    await expect
      .element(screen.getByRole("alert"))
      .toHaveTextContent("« nope » n'est pas une adresse valide.");

    await page.getByRole("button", { name: "Créer l'événement" }).click();
    await vi.waitFor(() => expect(api.create).toHaveBeenCalled());
    expect(vi.mocked(api.create).mock.calls[0]![1].participants).toEqual([]);
  });

  it("takes its texts from the catalogue: English when the language is English", async () => {
    const screen = await render(
      <StoryWrapper>
        <AppointmentEditor
          accountId="acc-a"
          api={fakeApi()}
          composeApi={fakeCompose()}
        />
      </StoryWrapper>,
    );
    await expect.element(page.getByLabelText("Title")).toBeVisible();
    await page.getByRole("button", { name: "Create the event" }).click();
    await expect
      .element(screen.getByRole("alert"))
      .toHaveTextContent("Enter a title.");
  });
});
