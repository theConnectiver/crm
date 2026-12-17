import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useGetList, useNotify, useTranslate } from "ra-core";
import { Link } from "react-router";
import { IconAction } from "../../misc/IconAction";
import { DateTimeField } from "@/components/ui/date-time-field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  createComposeApi,
  type ComposeApi,
  type Recipient,
} from "../../mail/compose/composeApi";
import { RecipientField } from "../../mail/compose/RecipientField";
import type { Deal } from "../../types";
import { InvitationStatus } from "../invitations/InvitationStatus";
import { useCalendarApi, type CalendarInfo } from "../views/calendarApi";
import { readableNames } from "../views/calendarNames";
import { zoneChoices } from "../views/zoneChoices";
import {
  createAppointmentsApi,
  type Appointment,
  type AppointmentsApi,
} from "./appointmentsApi";
import {
  changeZone,
  initialValues,
  parseForm,
  switchAllDay,
  withStart,
  type DefaultRange,
  type FormValues,
} from "./appointmentForm";

const defaultApi = createAppointmentsApi();
const defaultCompose = createComposeApi();

type TextField = "title" | "location";
type Item = { value: string; label: string };

/** The value of the "none" item of a list (Base UI Select has no empty value). */
const NONE = "__none__";
const ERROR_ID = "rdv-erreur";
/** A red asterisk after the label of a required field (drawn, not typed). */
const REQUIRED = "after:text-destructive after:content-['_*']";

/** The field a validation error is about, for the first one in the form. */
const fieldWithError = (values: FormValues): string => {
  if (values.title.trim() === "") return "rdv-titre";
  if (!values.start) return "rdv-debut";
  if (!values.end) return "rdv-fin";
  const parsed = parseForm(values);
  return !parsed.ok && parsed.error.key === "end_after_start"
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

/** A labelled choice list: the shadcn Select, never the browser's own. */
const Choice = ({
  id,
  label,
  value,
  items,
  onChange,
  disabled = false,
}: {
  id: string;
  label: string;
  value: string;
  items: Item[];
  onChange: (value: string) => void;
  disabled?: boolean;
}) => (
  <div className="flex flex-col gap-1">
    <Label id={`${id}-label`} htmlFor={id}>
      {label}
    </Label>
    <Select
      value={value}
      items={items}
      disabled={disabled}
      onValueChange={(next: string | null) => onChange(next ?? NONE)}
    >
      <SelectTrigger id={id} className="w-full" aria-labelledby={`${id}-label`}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {items.map((item) => (
          <SelectItem key={item.value} value={item.value}>
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  </div>
);

/**
 * Create or change an event of the organizer's calendar. With
 * `contactId` or `dealId` the event is linked to that record; a new event can
 * also be linked to a deal chosen in the form. Dates use the French picker, the
 * event can last all day, be saved in one of the organizer's calendars and
 * written in a time zone. Guests are picked from the shared address book
 * (contacts show as links to their record). In change mode the calendar is
 * locked (an event cannot move yet), it shows each invitee's answer and lets
 * the organizer cancel at once.
 */
export const AppointmentEditor = ({
  accountId,
  contactId,
  dealId,
  appointment,
  defaultParticipants = [],
  defaultRange,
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
  /** Start and end a new event opens on (dragged over the Agenda grid). */
  defaultRange?: DefaultRange;
  onSaved?: (appointment: Appointment) => void;
  api?: AppointmentsApi;
  composeApi?: Pick<ComposeApi, "suggest">;
}) => {
  const translate = useTranslate();
  const notify = useNotify();
  const text = (key: string, params?: object) =>
    translate(`crm.calendar.editor.${key}`, params);
  const calendarApi = useCalendarApi();
  const [values, setValues] = useState<FormValues>(() =>
    initialValues(appointment, dealId, defaultParticipants, defaultRange),
  );
  const [error, setError] = useState<string | null>(null);
  const [errorField, setErrorField] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [calendars, setCalendars] = useState<CalendarInfo[]>([]);
  // Contact id of each known address (lowercase), learned from the address book.
  const [contactIds, setContactIds] = useState<Record<string, number>>({});
  const cancelled = appointment?.status === "cancelled";
  const { data: deals } = useGetList<Deal>("deals", {
    pagination: { page: 1, perPage: 200 },
    sort: { field: "name", order: "ASC" },
    filter: { "archived_at@is": null },
  });

  // The organizer's calendars. A failure leaves only "Agenda par défaut" and
  // tells the user why the list is short.
  useEffect(() => {
    let live = true;
    Promise.resolve()
      .then(() => calendarApi.listCalendars(accountId))
      .then((found) => {
        if (live) setCalendars(found);
      })
      .catch(() => {
        if (live)
          notify("crm.calendar.editor.calendars_error", { type: "error" });
      });
    return () => {
      live = false;
    };
  }, [calendarApi, accountId, notify]);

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
    const { timeZone, ...fields } = parsed.value;
    const zone = timeZone === null ? {} : { timeZone };
    void run(() =>
      appointment
        ? api.update(accountId, appointment.uid, {
            ...fields,
            ...zone,
            // Only the stored calendar is accepted on update.
            ...(appointment.calendarId
              ? { calendarId: appointment.calendarId }
              : {}),
          })
        : api.create(accountId, {
            ...fields,
            ...zone,
            ...(values.calendarId ? { calendarId: values.calendarId } : {}),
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

  const calendarNames = readableNames(
    calendars,
    translate("crm.calendar.default_calendar"),
  );
  const calendarItems: Item[] = [
    { value: NONE, label: text("calendar_default") },
    ...calendars.map((c) => ({ value: c.id, label: calendarNames[c.id]! })),
    ...(values.calendarId !== "" &&
    !calendars.some((c) => c.id === values.calendarId)
      ? [{ value: values.calendarId, label: values.calendarId }]
      : []),
  ];
  const dealItems: Item[] = [
    { value: NONE, label: text("deal_none") },
    ...(deals ?? []).map((deal) => ({
      value: String(deal.id),
      label: deal.name,
    })),
  ];
  const zoneItems = zoneChoices(
    values.timeZone,
    translate("crm.datetime.locale"),
  );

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
      <label className="flex min-h-11 items-center justify-between gap-3 text-sm font-medium md:min-h-9">
        <span>{text("all_day")}</span>
        <Switch
          checked={values.allDay}
          disabled={cancelled}
          onCheckedChange={(checked) =>
            setValues((v) => switchAllDay(v, checked))
          }
        />
      </label>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(14rem,100%),1fr))] gap-3">
        <div className="flex flex-col gap-1">
          <Label htmlFor="rdv-debut" className={REQUIRED}>
            {text("start")}
          </Label>
          <DateTimeField
            id="rdv-debut"
            aria-label={text("start")}
            value={values.start || null}
            allDay={values.allDay}
            timeZone={values.timeZone}
            disabled={cancelled}
            onChange={(next) => setValues((v) => withStart(v, next ?? ""))}
          />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor="rdv-fin" className={REQUIRED}>
            {text("end")}
          </Label>
          <DateTimeField
            id="rdv-fin"
            aria-label={text("end")}
            value={values.end || null}
            allDay={values.allDay}
            timeZone={values.timeZone}
            disabled={cancelled}
            onChange={(next) => setValues((v) => ({ ...v, end: next ?? "" }))}
          />
        </div>
      </div>
      {!values.allDay && (
        <Choice
          id="rdv-fuseau"
          label={text("time_zone")}
          value={values.timeZone}
          items={zoneItems}
          disabled={cancelled}
          onChange={(next) => setValues((v) => changeZone(v, next))}
        />
      )}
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
        <Choice
          id="rdv-agenda"
          label={text("calendar")}
          value={values.calendarId === "" ? NONE : values.calendarId}
          items={calendarItems}
          disabled={cancelled || appointment !== undefined}
          onChange={(next) =>
            setValues((v) => ({
              ...v,
              calendarId: next === NONE ? "" : next,
            }))
          }
        />
        {appointment && (
          <p className="text-xs text-muted-foreground">
            {text("calendar_locked")}
          </p>
        )}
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
        <Choice
          id="rdv-affaire"
          label={text("deal")}
          value={values.dealId === null ? NONE : String(values.dealId)}
          items={dealItems}
          onChange={(next) =>
            setValues((v) => ({
              ...v,
              dealId: next === NONE ? null : Number(next),
            }))
          }
        />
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
