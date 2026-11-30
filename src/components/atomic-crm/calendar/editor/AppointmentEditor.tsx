import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { InvitationStatus } from "../invitations/InvitationStatus";
import {
  createAppointmentsApi,
  type Appointment,
  type AppointmentsApi,
} from "./appointmentsApi";
import { parseForm, toLocalInput, type FormValues } from "./appointmentForm";

const defaultApi = createAppointmentsApi();

const initial = (appointment?: Appointment): FormValues => ({
  title: appointment?.title ?? "",
  start: appointment ? toLocalInput(appointment.start) : "",
  end: appointment ? toLocalInput(appointment.end) : "",
  location: appointment?.location ?? "",
  participants: appointment?.participants.map((p) => p.email).join("\n") ?? "",
});

/**
 * Create or change an appointment of the organizer's calendar. With
 * `contactId` or `dealId` the appointment is linked to that record. In change
 * mode it shows each invitee's answer and lets the organizer cancel at once.
 */
export const AppointmentEditor = ({
  accountId,
  contactId,
  dealId,
  appointment,
  defaultParticipants = [],
  onSaved,
  api = defaultApi,
}: {
  accountId: string;
  contactId?: number;
  dealId?: number;
  appointment?: Appointment;
  /** Addresses filled in a new appointment, e.g. the contact's email. */
  defaultParticipants?: string[];
  onSaved?: (appointment: Appointment) => void;
  api?: AppointmentsApi;
}) => {
  const [values, setValues] = useState<FormValues>(() => {
    const v = initial(appointment);
    return appointment
      ? v
      : { ...v, participants: defaultParticipants.join("\n") };
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const cancelled = appointment?.status === "cancelled";

  const set =
    (name: keyof FormValues) => (event: { target: { value: string } }) =>
      setValues((v) => ({ ...v, [name]: event.target.value }));

  const run = async (action: () => Promise<Appointment>) => {
    setBusy(true);
    setError(null);
    try {
      // Await first: `onSaved?.(await action())` skips the action itself
      // when no `onSaved` is given.
      const saved = await action();
      onSaved?.(saved);
    } catch (e) {
      setError(
        e instanceof Error && e.message
          ? e.message
          : "L’enregistrement a échoué.",
      );
    } finally {
      setBusy(false);
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const parsed = parseForm(values);
    if (!parsed.ok) {
      setError(parsed.error);
      return;
    }
    void run(() =>
      appointment
        ? api.update(accountId, appointment.uid, parsed.value)
        : api.create(accountId, { ...parsed.value, contactId, dealId }),
    );
  };

  return (
    <form onSubmit={submit} noValidate className="flex w-full flex-col gap-3.5">
      <div className="flex flex-col gap-1">
        <Label htmlFor="rdv-titre">Titre</Label>
        <Input
          id="rdv-titre"
          value={values.title}
          onChange={set("title")}
          disabled={cancelled}
          required
        />
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(14rem,100%),1fr))] gap-3">
        <div className="flex flex-col gap-1">
          <Label htmlFor="rdv-debut">Début</Label>
          <Input
            id="rdv-debut"
            type="datetime-local"
            value={values.start}
            onChange={set("start")}
            disabled={cancelled}
            required
          />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="rdv-fin">Fin</Label>
          <Input
            id="rdv-fin"
            type="datetime-local"
            value={values.end}
            onChange={set("end")}
            disabled={cancelled}
            required
          />
        </div>
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor="rdv-lieu">Lieu</Label>
        <Input
          id="rdv-lieu"
          value={values.location}
          onChange={set("location")}
          disabled={cancelled}
        />
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor="rdv-invites">Invités</Label>
        <Textarea
          id="rdv-invites"
          rows={3}
          value={values.participants}
          onChange={set("participants")}
          disabled={cancelled}
          aria-describedby="rdv-invites-aide"
        />
        <p id="rdv-invites-aide" className="text-xs text-muted-foreground">
          Une adresse par ligne. Les invités du serveur reçoivent l’invitation
          de l’agenda ; pour une adresse extérieure, rien n’est envoyé par le
          CRM.
        </p>
      </div>
      {appointment && (
        <div className="flex flex-col gap-1">
          <p className="text-sm font-medium">Réponses</p>
          <InvitationStatus participants={appointment.participants} />
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {cancelled ? (
        <p className="text-sm text-muted-foreground">
          Ce rendez-vous est annulé.
        </p>
      ) : (
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="submit" disabled={busy}>
            {appointment ? "Enregistrer" : "Créer le rendez-vous"}
          </Button>
          {appointment && (
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() =>
                void run(() => api.cancel(accountId, appointment.uid))
              }
            >
              Annuler le rendez-vous
            </Button>
          )}
        </div>
      )}
    </form>
  );
};
