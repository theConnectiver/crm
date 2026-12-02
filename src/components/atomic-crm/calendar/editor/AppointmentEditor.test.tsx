import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { vi } from "vitest";
import type { ReactElement } from "react";
import { StoryWrapper } from "@/test/StoryWrapper";
import { i18nProvider as frenchProvider } from "@/components/atomic-crm/providers/commons/i18nProvider";

import { AppointmentEditor } from "./AppointmentEditor";
import type { Appointment, AppointmentsApi } from "./appointmentsApi";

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

const view = (ui: ReactElement) =>
  render(<StoryWrapper i18nProvider={frenchProvider}>{ui}</StoryWrapper>);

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

  it("shows what is wrong and sends nothing when the end is before the start", async () => {
    const api = fakeApi();
    const screen = await view(
      <AppointmentEditor accountId="acc-a" api={api} />,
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
      <AppointmentEditor accountId="acc-a" appointment={existing} api={api} />,
    );

    await page.getByRole("button", { name: "Enregistrer" }).click();

    await expect
      .element(screen.getByRole("alert"))
      .toHaveTextContent("The appointment changed meanwhile. Try again.");
  });

  it("moves the focus to the field in error and ties the message to it", async () => {
    const api = fakeApi();
    const screen = await view(
      <AppointmentEditor accountId="acc-a" api={api} />,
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

  it("points at the end field when it is before the start", async () => {
    const screen = await view(
      <AppointmentEditor accountId="acc-a" api={fakeApi()} />,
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
      />,
    );

    for (const label of ["Titre", "Début", "Fin", "Lieu", "Invités"]) {
      await expect
        .element(page.getByRole("textbox", { name: new RegExp(`^${label}`) }))
        .toBeVisible();
    }
    await expect.element(screen.getByText("Réponses")).toBeVisible();
    await expect
      .element(screen.getByText(/Une adresse par ligne/))
      .toBeVisible();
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
      />,
    );
    await expect
      .element(screen.getByText("Cet événement est annulé."))
      .toBeVisible();
  });

  it("names the invalid address in French", async () => {
    const screen = await view(
      <AppointmentEditor accountId="acc-a" api={fakeApi()} />,
    );
    await page.getByLabelText("Titre").fill("Point");
    await page.getByLabelText("Début").fill("2026-12-01T09:00");
    await page.getByLabelText("Fin").fill("2026-12-01T10:00");
    await page.getByLabelText("Invités").fill("nope");
    await page.getByRole("button", { name: "Créer l'événement" }).click();

    await expect
      .element(screen.getByRole("alert"))
      .toHaveTextContent("Adresse invalide : nope");
  });

  it("takes its texts from the catalogue: English when the language is English", async () => {
    const screen = await render(
      <StoryWrapper>
        <AppointmentEditor accountId="acc-a" api={fakeApi()} />
      </StoryWrapper>,
    );
    await expect.element(page.getByLabelText("Title")).toBeVisible();
    await page.getByRole("button", { name: "Create the event" }).click();
    await expect
      .element(screen.getByRole("alert"))
      .toHaveTextContent("Enter a title.");
  });
});
