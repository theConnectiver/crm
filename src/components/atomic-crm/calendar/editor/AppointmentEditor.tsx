import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ChevronDown } from "lucide-react";
import { useGetList, useTranslate } from "ra-core";
import { Link } from "react-router";
import { IconAction } from "../../misc/IconAction";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  createComposeApi,
  type ComposeApi,
  type Recipient,
} from "../../mail/compose/composeApi";
import { RecipientField } from "../../mail/compose/RecipientField";
import type { Deal } from "../../types";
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
const defaultCompose = createComposeApi();

const initial = (
  appointment: Appointment | undefined,
  dealId: number | undefined,
  defaultParticipants: string[],
): FormValues => ({
  title: appointment?.title ?? "",
  start: appointment ? toLocalInput(appointment.start) : "",
  end: appointment ? toLocalInput(appointment.end) : "",
  location: appointment?.location ?? "",
  participants: appointment
    ? appointment.participants.map((p) =>
        p.name ? { email: p.email, name: p.name } : { email: p.email },
      )
    : defaultParticipants.map((email) => ({ email })),
  dealId: appointment ? appointment.dealId : (dealId ?? null),
});

type TextField = "title" | "start" | "end" | "location";

const ERROR_ID = "rdv-erreur";
/** A red asterisk after the label of a required field (drawn, not typed). */
const REQUIRED = "after:text-destructive after:content-['_*']";
const SELECT =
  "h-10 w-full appearance-none rounded-md border border-input bg-transparent py-2 pr-8 pl-3 text-sm outline-0 focus-visible:outline-2 focus-visible:outline-ring max-md:h-11";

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
 * `contactId` or `dealId` the event is linked to that record; a new event can
 * also be linked to a deal chosen in the form. Guests are picked from the
 * shared address book (contacts show as links to their record). In change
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
  composeApi = defaultCompose,
}: {
  accountId: string;
  contactId?: number;
  dealId?: number;
  appointment?: Appointment;
  /** Addresses filled in a new event, e.g. the contact's email. */
  defaultParticipants?: string[];
  onSaved?: (appointment: Appointment) => void;
  api?: AppointmentsApi;
  composeApi?: Pick<ComposeApi, "suggest">;
}) => {
  const translate = useTranslate();
  const text = (key: string, params?: object) =>
    translate(`crm.calendar.editor.${key}`, params);
  const [values, setValues] = useState<FormValues>(() =>
    initial(appointment, dealId, defaultParticipants),
  );
  const [error, setError] = useState<string | null>(null);
  const [errorField, setErrorField] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Contact id of each known address (lowercase), learned from the address book.
  const [contactIds, setContactIds] = useState<Record<string, number>>({});
  const cancelled = appointment?.status === "cancelled";
  const { data: deals } = useGetList<Deal>("deals", {
    pagination: { page: 1, perPage: 200 },
    sort: { field: "name", order: "ASC" },
    filter: { "archived_at@is": null },
  });

  const search = useCallback(
    async (q: string) => {
      const found = await composeApi.suggest(accountId, q);
      setContactIds((known) => {
        const next = { ...known };
        for (const s of found) next[s.email.toLowerCase()] = s.contactId;
        return next;
      });
      return found;
    },
    [composeApi, accountId],
  );

  // Addresses already in the form (saved guests, the contact's e-mail): find
  // the contact each one belongs to so its chip links to the record.
  const startAddresses = (
    appointment
      ? appointment.participants.map((p) => p.email)
      : defaultParticipants
  ).join(",");
  useEffect(() => {
    for (const address of startAddresses.split(",").filter(Boolean)) {
      search(address).catch(() => undefined);
    }
  }, [startAddresses, search]);

  const linkOf = (recipient: Recipient): string | undefined => {
    const id = contactIds[recipient.email.toLowerCase()];
    return id === undefined ? undefined : `/contacts/${id}/show`;
  };

  const set = (name: TextField) => (event: { target: { value: string } }) =>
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
        : api.create(accountId, {
            ...parsed.value,
            contactId,
            dealId: values.dealId ?? undefined,
          }),
    );
  };

  const linkedDeal =
    appointment?.dealId != null
      ? (deals?.find((d) => Number(d.id) === appointment.dealId)?.name ??
        `#${appointment.dealId}`)
      : null;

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
      {appointment ? (
        linkedDeal !== null && (
          <div className="flex flex-col gap-1">
            <p className="text-sm font-medium">{text("deal")}</p>
            <Link
              to={`/deals/${appointment.dealId}/show`}
              className="inline-flex min-h-11 items-center text-sm hover:underline md:min-h-0"
            >
              {linkedDeal}
            </Link>
          </div>
        )
      ) : (
        <div className="flex flex-col gap-1">
          <Label htmlFor="rdv-affaire">{text("deal")}</Label>
          <span className="relative block">
            <select
              id="rdv-affaire"
              value={values.dealId ?? ""}
              onChange={(event) =>
                setValues((v) => ({
                  ...v,
                  dealId:
                    event.target.value === ""
                      ? null
                      : Number(event.target.value),
                }))
              }
              className={SELECT}
            >
              <option value="">{text("deal_none")}</option>
              {(deals ?? []).map((deal) => (
                <option key={deal.id} value={String(deal.id)}>
                  {deal.name}
                </option>
              ))}
            </select>
            <ChevronDown
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 right-2 size-4 -translate-y-1/2 text-muted-foreground"
            />
          </span>
        </div>
      )}
      <div className="flex flex-col gap-1">
        {/* A fieldset locks the whole field (input and remove buttons) for a cancelled event. */}
        <fieldset disabled={cancelled} className="m-0 min-w-0 border-0 p-0">
          <RecipientField
            inputId="rdv-invites"
            ariaInvalid={errorField === "rdv-invites"}
            ariaDescribedBy={
              errorField === "rdv-invites" ? ERROR_ID : undefined
            }
            label={text("invitees")}
            value={values.participants}
            onChange={(next) =>
              setValues((v) => ({ ...v, participants: next }))
            }
            search={search}
            linkOf={linkOf}
          />
        </fieldset>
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
