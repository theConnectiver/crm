import { useState, type FormEvent } from "react";
import { useTranslate } from "ra-core";
import { IconAction } from "../../misc/IconAction";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { InvitationStatus } from "../invitations/InvitationStatus";
import {
  createAppointmentsApi,
  type Appointment,
  type AppointmentsApi,
} from "./appointmentsApi";
import {
  parseForm,
  toLocalInput,
  toUtc,
  type FormValues,
} from "./appointmentForm";

const defaultApi = createAppointmentsApi();

const initial = (appointment?: Appointment): FormValues => ({
  title: appointment?.title ?? "",
  start: appointment ? toLocalInput(appointment.start) : "",
  end: appointment ? toLocalInput(appointment.end) : "",
  location: appointment?.location ?? "",
  participants: appointment?.participants.map((p) => p.email).join("\n") ?? "",
});

const ERROR_ID = "rdv-erreur";
/** A red asterisk after the label of a required field (drawn, not typed). */
const REQUIRED = "after:text-destructive after:content-['_*']";

/** The field a validation error is about, for the first one in the form. */
const fieldWithError = (values: FormValues): string => {
  if (values.title.trim() === "") return "rdv-titre";
  if (!toUtc(values.start)) return "rdv-debut";
  if (!toUtc(values.end)) return "rdv-fin";
  return Date.parse(toUtc(values.end)!) <= Date.parse(toUtc(values.start)!)
    ? "rdv-fin"
    : "rdv-invites";
};

/** Props that tie a required field to the error shown under the form. */
const fieldProps = (
  id: string,
  errorField: string | null,
  required = false,
) => ({
  "aria-required": required || undefined,
  "aria-invalid": errorField === id || undefined,
  "aria-describedby": errorField === id ? ERROR_ID : undefined,
});

/**
 * Create or change an event of the organizer's calendar. With
 * `contactId` or `dealId` the event is linked to that record. In change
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
  /** Addresses filled in a new event, e.g. the contact's email. */
  defaultParticipants?: string[];
  onSaved?: (appointment: Appointment) => void;
  api?: AppointmentsApi;
}) => {
  const translate = useTranslate();
  const text = (key: string, params?: object) =>
    translate(`crm.calendar.editor.${key}`, params);
  const [values, setValues] = useState<FormValues>(() => {
    const v = initial(appointment);
    return appointment
      ? v
      : { ...v, participants: defaultParticipants.join("\n") };
  });
  const [error, setError] = useState<string | null>(null);
  const [errorField, setErrorField] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const cancelled = appointment?.status === "cancelled";

  const set =
    (name: keyof FormValues) => (event: { target: { value: string } }) =>
      setValues((v) => ({ ...v, [name]: event.target.value }));

  const run = async (action: () => Promise<Appointment>) => {
    setBusy(true);
    setError(null);
    setErrorField(null);
    try {
      // Await first: `onSaved?.(await action())` skips the action itself
      // when no `onSaved` is given.
      const saved = await action();
      onSaved?.(saved);
    } catch (e) {
      setError(
        e instanceof Error && e.message ? e.message : text("save_failed"),
      );
    } finally {
      setBusy(false);
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const parsed = parseForm(values);
    if (!parsed.ok) {
      const field = fieldWithError(values);
      setError(text(`errors.${parsed.error.key}`, parsed.error.params));
      setErrorField(field);
      document.getElementById(field)?.focus();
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
        <Label htmlFor="rdv-titre" className={REQUIRED}>
          {text("title")}
        </Label>
        <Input
          id="rdv-titre"
          value={values.title}
          onChange={set("title")}
          disabled={cancelled}
          required
          {...fieldProps("rdv-titre", errorField, true)}
        />
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(14rem,100%),1fr))] gap-3">
        <div className="flex flex-col gap-1">
          <Label htmlFor="rdv-debut" className={REQUIRED}>
            {text("start")}
          </Label>
          <Input
            id="rdv-debut"
            type="datetime-local"
            value={values.start}
            onChange={set("start")}
            disabled={cancelled}
            required
            {...fieldProps("rdv-debut", errorField, true)}
          />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="rdv-fin" className={REQUIRED}>
            {text("end")}
          </Label>
          <Input
            id="rdv-fin"
            type="datetime-local"
            value={values.end}
            onChange={set("end")}
            disabled={cancelled}
            required
            {...fieldProps("rdv-fin", errorField, true)}
          />
        </div>
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor="rdv-lieu">{text("location")}</Label>
        <Input
          id="rdv-lieu"
          value={values.location}
          onChange={set("location")}
          disabled={cancelled}
        />
      </div>
      <div className="flex flex-col gap-1">
        <Label htmlFor="rdv-invites">{text("invitees")}</Label>
        <Textarea
          id="rdv-invites"
          rows={3}
          value={values.participants}
          onChange={set("participants")}
          disabled={cancelled}
          {...fieldProps("rdv-invites", errorField)}
          aria-describedby={
            errorField === "rdv-invites"
              ? `rdv-invites-aide ${ERROR_ID}`
              : "rdv-invites-aide"
          }
        />
        <p id="rdv-invites-aide" className="text-xs text-muted-foreground">
          {text("invitees_help")}
        </p>
      </div>
      {appointment && (
        <div className="flex flex-col gap-1">
          <p className="text-sm font-medium">{text("answers")}</p>
          <InvitationStatus participants={appointment.participants} />
        </div>
      )}
      {error && (
        <p id={ERROR_ID} role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {cancelled ? (
        <p className="text-sm text-muted-foreground">{text("cancelled")}</p>
      ) : (
        <div className="flex flex-wrap justify-end gap-2">
          <IconAction
            type="submit"
            variant="default"
            action={appointment ? "save" : "createAppointment"}
            label={appointment ? text("save") : text("create")}
            disabled={busy}
          />
          {appointment && (
            <IconAction
              action="cancelAppointment"
              tone="danger"
              label={text("cancel_event")}
              disabled={busy}
              onClick={() =>
                void run(() => api.cancel(accountId, appointment.uid))
              }
            />
          )}
        </div>
      )}
    </form>
  );
};
