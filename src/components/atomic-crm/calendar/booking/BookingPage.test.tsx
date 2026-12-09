import { render } from "vitest-browser-react";

import { BookingPage } from "./BookingPage";
import { BookingError, type PublicBookingApi } from "./bookingApi";

const slots = [
  { start: "2026-12-14T08:00:00.000Z", end: "2026-12-14T08:30:00.000Z" },
  { start: "2026-12-14T08:30:00.000Z", end: "2026-12-14T09:00:00.000Z" },
];
const data = {
  title: "Intro call",
  durationMinutes: 30,
  timeZone: "Europe/Paris",
  slots,
};

describe("public booking page", () => {
  it("lets a visitor pick a free slot, give a name and an address, and book it", async () => {
    const booked: unknown[] = [];
    const api: PublicBookingApi = {
      slots: async () => data,
      book: async (_token, visitor) => {
        booked.push(visitor);
        return slots[0]!;
      },
    };
    const screen = await render(<BookingPage token="bk_t" api={api} />);
    await expect
      .element(screen.getByRole("heading", { name: "Intro call" }))
      .toBeVisible();

    await screen.getByText("09:00").click();
    await screen.getByLabelText("Votre nom").fill("Camille Martin");
    await screen
      .getByLabelText("Votre adresse e-mail")
      .fill("camille.martin@exemple.fr");
    await screen.getByRole("button", { name: "Réserver ce créneau" }).click();

    await expect
      .element(screen.getByText(/Votre rendez-vous est réservé/))
      .toBeVisible();
    expect(booked).toEqual([
      {
        start: slots[0]!.start,
        name: "Camille Martin",
        email: "camille.martin@exemple.fr",
      },
    ]);
  });

  it("tells the visitor a slot was just taken and offers the remaining ones", async () => {
    let calls = 0;
    const api: PublicBookingApi = {
      slots: async () => {
        calls += 1;
        return calls === 1 ? data : { ...data, slots: [slots[1]!] };
      },
      book: async () => {
        throw new BookingError(409);
      },
    };
    const screen = await render(<BookingPage token="bk_t" api={api} />);
    await screen.getByText("09:00").click();
    await screen.getByLabelText("Votre nom").fill("Camille Martin");
    await screen
      .getByLabelText("Votre adresse e-mail")
      .fill("camille.martin@exemple.fr");
    await screen.getByRole("button", { name: "Réserver ce créneau" }).click();

    await expect
      .element(screen.getByRole("alert"))
      .toHaveTextContent(
        "Ce créneau vient d'être pris. Choisissez-en un autre.",
      );
    await expect.element(screen.getByText("09:30")).toBeVisible();
    await expect.element(screen.getByText("09:00")).not.toBeInTheDocument();
  });

  it("says the link is no longer valid when it was revoked", async () => {
    const api: PublicBookingApi = {
      slots: async () => {
        throw new BookingError(404);
      },
      book: async () => slots[0]!,
    };
    const screen = await render(<BookingPage token="bk_t" api={api} />);

    await expect
      .element(screen.getByRole("alert"))
      .toHaveTextContent("Ce lien de réservation n'est plus valable.");
  });
});
