import { useEffect, useState } from "react";

import { IconAction } from "../../misc/IconAction";

import {
  BookingError,
  createPublicBookingApi,
  type PublicBooking,
  type PublicBookingApi,
  type Slot,
} from "./bookingApi";

// The visitor's page is outside the signed-in app (no session, no i18n
// provider), so its few French strings live here.
const FR = {
  loading: "Chargement des créneaux…",
  gone: "Ce lien de réservation n'est plus valable.",
  failed: "Les créneaux n'ont pas pu être chargés. Réessayez plus tard.",
  none: "Aucun créneau n'est disponible pour le moment.",
  pick: "Choisissez un créneau",
  name: "Votre nom",
  email: "Votre adresse e-mail",
  book: "Réserver ce créneau",
  taken: "Ce créneau vient d'être pris. Choisissez-en un autre.",
  tooMany: "Trop de tentatives. Réessayez dans une minute.",
  invalid: "Vérifiez votre nom et votre adresse e-mail.",
  error: "La réservation a échoué. Réessayez.",
  done: "Votre rendez-vous est réservé",
  brand: "COSMO CRM",
};

const day = (iso: string) =>
  new Intl.DateTimeFormat("fr-FR", {
    dateStyle: "full",
    timeZone: "Europe/Paris",
  }).format(new Date(iso));
const hour = (iso: string) =>
  new Intl.DateTimeFormat("fr-FR", {
    timeStyle: "short",
    timeZone: "Europe/Paris",
  }).format(new Date(iso));

const defaultApi = createPublicBookingApi();

/** Public page of a booking link: free slots only, one form, no account. */
export const BookingPage = ({
  token,
  api = defaultApi,
}: {
  token: string;
  api?: PublicBookingApi;
}) => {
  const [data, setData] = useState<PublicBooking>();
  const [problem, setProblem] = useState<string>();
  const [picked, setPicked] = useState<string>();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [booked, setBooked] = useState<Slot>();

  const load = () =>
    api
      .slots(token)
      .then((next) => {
        setData(next);
        setPicked(undefined);
      })
      .catch((error: unknown) =>
        setProblem(
          error instanceof BookingError && error.status === 404
            ? FR.gone
            : FR.failed,
        ),
      );

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const book = async () => {
    if (!picked) return;
    setProblem(undefined);
    try {
      setBooked(await api.book(token, { start: picked, name, email }));
    } catch (error) {
      const status = error instanceof BookingError ? error.status : 0;
      setProblem(
        status === 409
          ? FR.taken
          : status === 429
            ? FR.tooMany
            : status === 400 || status === 422
              ? FR.invalid
              : status === 404
                ? FR.gone
                : FR.error,
      );
      if (status === 409) await load();
    }
  };

  const byDay = new Map<string, Slot[]>();
  for (const slot of data?.slots ?? []) {
    const key = day(slot.start);
    byDay.set(key, [...(byDay.get(key) ?? []), slot]);
  }
  const ready = picked && name.trim() !== "" && email.trim() !== "";

  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col gap-6 px-4 py-8">
      <p className="text-sm text-muted-foreground">{FR.brand}</p>
      <h1 className="text-2xl font-semibold">{data?.title ?? ""}</h1>

      {problem && (
        <p role="alert" className="text-sm text-destructive">
          {problem}
        </p>
      )}

      {booked ? (
        <p role="status" className="text-base">
          {FR.done} : {day(booked.start)}, {hour(booked.start)}.
        </p>
      ) : !data ? (
        !problem && <p role="status">{FR.loading}</p>
      ) : data.slots.length === 0 ? (
        <p role="status">{FR.none}</p>
      ) : (
        <form
          className="flex flex-col gap-6"
          onSubmit={(event) => {
            event.preventDefault();
            void book();
          }}
        >
          <fieldset className="flex flex-col gap-4">
            <legend className="mb-2 font-medium">{FR.pick}</legend>
            {[...byDay].map(([label, slots]) => (
              <div key={label} className="flex flex-col gap-2">
                <p className="text-sm font-medium capitalize">{label}</p>
                <div className="flex flex-wrap gap-2">
                  {slots.map((slot) => (
                    <label
                      key={slot.start}
                      className="flex min-h-11 min-w-20 cursor-pointer items-center justify-center rounded-md border px-3 text-base has-[:checked]:border-primary has-[:checked]:bg-primary has-[:checked]:text-primary-foreground"
                    >
                      <input
                        type="radio"
                        name="slot"
                        className="sr-only"
                        value={slot.start}
                        checked={picked === slot.start}
                        onChange={() => setPicked(slot.start)}
                      />
                      {hour(slot.start)}
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </fieldset>
          <label className="flex flex-col gap-1 text-sm">
            {FR.name}
            <input
              className="min-h-11 rounded-md border bg-background px-3 text-base"
              value={name}
              maxLength={100}
              autoComplete="name"
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm">
            {FR.email}
            <input
              type="email"
              className="min-h-11 rounded-md border bg-background px-3 text-base"
              value={email}
              maxLength={254}
              autoComplete="email"
              onChange={(event) => setEmail(event.target.value)}
            />
          </label>
          <div>
            <IconAction
              action="bookSlot"
              variant="default"
              label={FR.book}
              type="submit"
              disabled={!ready}
            />
          </div>
        </form>
      )}
    </main>
  );
};
