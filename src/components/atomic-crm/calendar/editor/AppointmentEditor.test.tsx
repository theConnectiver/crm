import { render } from "vitest-browser-react";
import { page, userEvent } from "vitest/browser";
import { vi } from "vitest";
import type { ReactElement } from "react";
import { StoryWrapper, buildDeal } from "@/test/StoryWrapper";
import { i18nProvider as frenchProvider } from "@/components/atomic-crm/providers/commons/i18nProvider";

import { AppointmentEditor } from "./AppointmentEditor";
import type { Appointment, AppointmentsApi } from "./appointmentsApi";
import type { ComposeApi, Suggestion } from "../../mail/compose/composeApi";
import { CalendarApiContext, type CalendarApi } from "../views/calendarApi";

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
  allDay: false,
  calendarId: null,
  timeZone: "Europe/Paris",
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

const calendarApi = {
  listCalendars: vi.fn(async () => [
    { id: "cal-1", name: "Personal" },
    { id: "cal-2", name: "Work" },
  ]),
} as unknown as CalendarApi;

const deals = [
  buildDeal({ id: 3, name: "Refonte site" }),
  buildDeal({
    id: 4,
    name: "Ancienne affaire",
    archived_at: "2025-01-01T00:00:00.000Z",
  }),
];

const view = (ui: ReactElement, calendars: CalendarApi = calendarApi) =>
  render(
    <StoryWrapper i18nProvider={frenchProvider} data={{ deals }}>
      <CalendarApiContext.Provider value={calendars}>
        {ui}
      </CalendarApiContext.Provider>
    </StoryWrapper>,
  );

const field = (name: "Début" | "Fin") =>
  page.getByRole("button", { name, exact: true });

/** Opens a date field, picks one quick chip, closes the picker. */
const pickDay = async (name: "Début" | "Fin", chip: string) => {
  await field(name).click();
  await page.getByRole("button", { name: chip, exact: true }).click();
  await userEvent.keyboard("{Escape}");
  await expect
    .element(page.getByRole("button", { name: chip, exact: true }))
    .not.toBeInTheDocument();
};

const choose = async (combobox: string, option: string | RegExp) => {
  await page.getByRole("combobox", { name: combobox, exact: true }).click();
  await page.getByRole("option", { name: option }).click();
};

const lastCreate = (api: AppointmentsApi) =>
  vi.mocked(api.create).mock.calls[0]![1];

describe("AppointmentEditor", () => {
  it("tells the user when the calendar list cannot be loaded", async () => {
    const failing = {
      listCalendars: vi.fn(async () => {
        throw new Error("network down");
      }),
    } as unknown as CalendarApi;
    await view(
      <AppointmentEditor
        accountId="acc-a"
        api={fakeApi()}
        composeApi={fakeCompose()}
      />,
      failing,
    );

    await expect
      .element(page.getByText(/Impossible de charger vos agendas/))
      .toBeVisible();
  });

  it("creates a timed event linked to the contact, one hour long, in the default zone, with the invited addresses", async () => {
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
    await pickDay("Début", "Demain");
    await page.getByRole("button", { name: "Créer l'événement" }).click();

    await vi.waitFor(() => expect(onSaved).toHaveBeenCalled());
    const input = lastCreate(api);
    expect(input).toMatchObject({
      title: "Point projet",
      contactId: 4,
      allDay: false,
      timeZone: "Europe/Paris",
      participants: [{ email: "ada@example.test" }],
    });
    expect(input.start).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:00:00Z$/);
    expect(Date.parse(input.end) - Date.parse(input.start)).toBe(3_600_000);
    expect(input).not.toHaveProperty("calendarId");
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
    await pickDay("Début", "Demain");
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

  it("saves an all-day event of several days in the Work calendar: dates only, exclusive end, no zone", async () => {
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

    await page.getByLabelText("Titre").fill("Séminaire");
    await choose("Agenda", "Work");
    await page.getByRole("switch", { name: "Toute la journée" }).click();
    await expect
      .element(page.getByRole("combobox", { name: "Fuseau horaire" }))
      .not.toBeInTheDocument();
    await pickDay("Début", "Demain");
    await pickDay("Fin", "Semaine prochaine");
    await page.getByRole("button", { name: "Créer l'événement" }).click();

    await vi.waitFor(() => expect(onSaved).toHaveBeenCalled());
    const input = lastCreate(api);
    expect(input).toMatchObject({ allDay: true, calendarId: "cal-2" });
    expect(input.start).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(input.end).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // Début tomorrow, last day in a week: the exclusive end is 7 days after the start.
    expect(Date.parse(input.end) - Date.parse(input.start)).toBe(
      7 * 86_400_000,
    );
    expect(input).not.toHaveProperty("timeZone");
  });

  it("writes the event in the zone chosen and keeps its wall time", async () => {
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

    await page.getByLabelText("Titre").fill("Appel New York");
    await choose("Fuseau horaire", /^New York/);
    await pickDay("Début", "Demain");
    await page.getByRole("button", { name: "Créer l'événement" }).click();

    await vi.waitFor(() => expect(onSaved).toHaveBeenCalled());
    const input = lastCreate(api);
    expect(input.timeZone).toBe("America/New_York");
    const hour = new Intl.DateTimeFormat("en-GB", {
      timeZone: "America/New_York",
      hour: "2-digit",
      hourCycle: "h23",
    }).format(Date.parse(input.start));
    expect(hour).toBe("09");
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

    await page.getByRole("combobox", { name: "Affaire" }).click();
    await expect
      .element(page.getByRole("option", { name: "Refonte site" }))
      .toBeInTheDocument();
    await expect
      .element(page.getByRole("option", { name: "Ancienne affaire" }))
      .not.toBeInTheDocument();
    await page.getByRole("option", { name: "Refonte site" }).click();
    await page.getByLabelText("Titre").fill("Point projet");
    await pickDay("Début", "Demain");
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
    await pickDay("Début", "Demain");
    await page.getByRole("button", { name: "Créer l'événement" }).click();

    await vi.waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(lastCreate(api).dealId).toBeUndefined();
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

    await expect
      .element(page.getByRole("combobox", { name: "Affaire" }))
      .toHaveTextContent("Refonte site");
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
      .element(page.getByRole("combobox", { name: "Affaire" }))
      .not.toBeInTheDocument();
  });

  it("locks the calendar of a saved event and sends its stored calendar back with all-day and both times", async () => {
    const api = fakeApi();
    await view(
      <AppointmentEditor
        accountId="acc-a"
        appointment={{ ...existing, calendarId: "cal-2" }}
        api={api}
        composeApi={fakeCompose()}
      />,
    );

    const calendar = page.getByRole("combobox", {
      name: "Agenda",
      exact: true,
    });
    await expect.element(calendar).toBeDisabled();
    await expect.element(calendar).toHaveTextContent("Work");
    await expect
      .element(
        page.getByText("Un événement existant ne peut pas changer d'agenda."),
      )
      .toBeVisible();
    await page.getByRole("button", { name: "Enregistrer" }).click();

    await vi.waitFor(() => expect(api.update).toHaveBeenCalled());
    expect(api.update).toHaveBeenCalledWith(
      "acc-a",
      "u1@crm",
      expect.objectContaining({
        calendarId: "cal-2",
        allDay: false,
        start: "2026-12-01T09:00:00Z",
        end: "2026-12-01T10:00:00Z",
        timeZone: "Europe/Paris",
      }),
    );
  });

  it("sends no calendar on update when the event is in the default calendar", async () => {
    const api = fakeApi();
    await view(
      <AppointmentEditor
        accountId="acc-a"
        appointment={existing}
        api={api}
        composeApi={fakeCompose()}
      />,
    );

    await page.getByRole("button", { name: "Enregistrer" }).click();

    await vi.waitFor(() => expect(api.update).toHaveBeenCalled());
    expect(vi.mocked(api.update).mock.calls[0]![2]).not.toHaveProperty(
      "calendarId",
    );
  });

  it("shows an all-day event by its first and last day and saves it back unchanged", async () => {
    const api = fakeApi();
    await view(
      <AppointmentEditor
        accountId="acc-a"
        appointment={{
          ...existing,
          allDay: true,
          timeZone: null,
          start: "2026-12-01",
          end: "2026-12-03",
        }}
        api={api}
        composeApi={fakeCompose()}
      />,
    );

    await expect.element(field("Début")).toHaveTextContent("1 déc. 2026");
    await expect.element(field("Fin")).toHaveTextContent("2 déc. 2026");
    await expect
      .element(page.getByRole("switch", { name: "Toute la journée" }))
      .toBeChecked();
    await page.getByRole("button", { name: "Enregistrer" }).click();

    await vi.waitFor(() => expect(api.update).toHaveBeenCalled());
    const changes = vi.mocked(api.update).mock.calls[0]![2];
    expect(changes).toMatchObject({
      allDay: true,
      start: "2026-12-01",
      end: "2026-12-03",
    });
    expect(changes).not.toHaveProperty("timeZone");
  });

  it("turns a timed event into an all-day one by sending the dates of start and end together", async () => {
    const api = fakeApi();
    await view(
      <AppointmentEditor
        accountId="acc-a"
        appointment={existing}
        api={api}
        composeApi={fakeCompose()}
      />,
    );

    await page.getByRole("switch", { name: "Toute la journée" }).click();
    await page.getByRole("button", { name: "Enregistrer" }).click();

    await vi.waitFor(() => expect(api.update).toHaveBeenCalled());
    expect(vi.mocked(api.update).mock.calls[0]![2]).toMatchObject({
      allDay: true,
      start: "2026-12-01",
      end: "2026-12-02",
    });
  });

  it("shows what is wrong, points at the end field and sends nothing when the end is before the start", async () => {
    const api = fakeApi();
    const screen = await view(
      <AppointmentEditor
        accountId="acc-a"
        api={api}
        composeApi={fakeCompose()}
      />,
    );

    await page.getByLabelText("Titre").fill("Point");
    await pickDay("Début", "Demain");
    await pickDay("Fin", "Aujourd'hui");
    await page.getByRole("button", { name: "Créer l'événement" }).click();

    await expect
      .element(screen.getByRole("alert"))
      .toHaveTextContent("La fin doit être après le début.");
    expect(document.activeElement).toBe(field("Fin").element());
    expect(api.create).not.toHaveBeenCalled();
  });

  it("points at the start field when no date is chosen", async () => {
    const screen = await view(
      <AppointmentEditor
        accountId="acc-a"
        api={fakeApi()}
        composeApi={fakeCompose()}
      />,
    );

    await page.getByLabelText("Titre").fill("Point");
    await page.getByRole("button", { name: "Créer l'événement" }).click();

    await expect
      .element(screen.getByRole("alert"))
      .toHaveTextContent("Indiquez le début et la fin.");
    expect(document.activeElement).toBe(field("Début").element());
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
    await pickDay("Début", "Demain");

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

  it("writes every text of the form in French, with no native date input or select and no 'rendez-vous'", async () => {
    const screen = await view(
      <AppointmentEditor
        accountId="acc-a"
        appointment={existing}
        api={fakeApi()}
        composeApi={fakeCompose()}
      />,
    );

    for (const label of ["Titre", "Lieu"]) {
      await expect
        .element(page.getByRole("textbox", { name: new RegExp(`^${label}`) }))
        .toBeVisible();
    }
    for (const name of ["Début", "Fin"] as const) {
      await expect.element(field(name)).toBeVisible();
    }
    for (const name of ["Fuseau horaire", "Agenda"]) {
      await expect
        .element(page.getByRole("combobox", { name, exact: true }))
        .toBeVisible();
    }
    await expect
      .element(page.getByRole("switch", { name: "Toute la journée" }))
      .toBeVisible();
    await expect
      .element(page.getByRole("combobox", { name: "Invités" }))
      .toBeVisible();
    await expect.element(screen.getByText("Réponses")).toBeVisible();
    await expect.element(screen.getByText(/Tapez un nom/)).toBeVisible();
    await expect
      .element(page.getByRole("button", { name: "Annuler l'événement" }))
      .toBeVisible();
    expect(document.querySelector("input[type=datetime-local]")).toBeNull();
    expect(document.querySelector("select")).toBeNull();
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
    await expect.element(field("Début")).toBeDisabled();
    await expect
      .element(page.getByRole("switch", { name: "Toute la journée" }))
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
    await pickDay("Début", "Demain");
    await page.getByRole("combobox", { name: "Invités" }).fill("nope");
    await userEvent.keyboard("{Enter}");

    await expect
      .element(screen.getByRole("alert"))
      .toHaveTextContent("« nope » n'est pas une adresse valide.");

    await page.getByRole("button", { name: "Créer l'événement" }).click();
    await vi.waitFor(() => expect(api.create).toHaveBeenCalled());
    expect(lastCreate(api).participants).toEqual([]);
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
    await expect
      .element(page.getByRole("switch", { name: "All day" }))
      .toBeVisible();
    await page.getByRole("button", { name: "Create the event" }).click();
    await expect
      .element(screen.getByRole("alert"))
      .toHaveTextContent("Enter a title.");
  });
});
