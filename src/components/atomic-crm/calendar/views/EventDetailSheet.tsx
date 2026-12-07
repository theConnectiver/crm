import { CalendarDays, Clock, Users, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { useTranslate } from "ra-core";
import { DrawerTitle } from "@/components/ui/drawer";
import { cn } from "@/lib/utils";
import type { ActionKey } from "../../misc/actionIcons";
import { FormDrawer } from "../../misc/FormDrawer";
import { IconAction } from "../../misc/IconAction";
import { AppointmentEditor } from "../editor/AppointmentEditor";
import {
  createAppointmentsApi,
  type Appointment,
  type AppointmentsApi,
} from "../editor/appointmentsApi";
import {
  InvitationStatus,
  type InvitedParticipant,
} from "../invitations/InvitationStatus";
import type { InvitationAnswer } from "../invitations/invitationsApi";
import {
  PARTICIPANT_STATUS_LABEL,
  type ParticipantStatus,
} from "../invitations/participantStatus";
import type { EventParticipant, CalendarEvent, Occurrence } from "./recurrence";
import { timeText, toneOf, type ViewContext } from "./viewContext";
import { zonePlace } from "./zoneChoices";
import { clockIn, isValidZone } from "./zonedTime";

const defaultAppointmentsApi = createAppointmentsApi();

const ANSWERS: {
  status: InvitationAnswer;
  key: "accept" | "maybe" | "decline";
  action: ActionKey;
}[] = [
  { status: "accepted", key: "accept", action: "acceptInvitation" },
  { status: "tentative", key: "maybe", action: "maybeInvitation" },
  { status: "declined", key: "decline", action: "declineInvitation" },
];

const emailOf = (participant: EventParticipant): string =>
  (
    participant.email ??
    participant.sendTo?.imip?.replace(/^mailto:/i, "") ??
    ""
  )
    .trim()
    .toLowerCase();

const statusOf = (participant: EventParticipant): ParticipantStatus =>
  participant.participationStatus &&
  participant.participationStatus in PARTICIPANT_STATUS_LABEL
    ? (participant.participationStatus as ParticipantStatus)
    : "needs-action";

type Editing =
  | { state: "loading" }
  | { state: "failed" }
  | { state: "ready"; appointment: Appointment };

const Row = ({
  label,
  icon: Icon,
  children,
}: {
  label: string;
  icon: LucideIcon;
  children: React.ReactNode;
}) => (
  <div className="flex items-start gap-3">
    <span
      aria-hidden="true"
      className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand-strong"
    >
      <Icon className="size-4.5" />
    </span>
    <div className="min-w-0 flex-1 pt-0.5">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="mt-0.5">{children}</dd>
    </div>
  </div>
);

/**
 * What a tap on an event opens: a bottom sheet on a phone, a bounded side
 * sheet on a computer. Title, time (and the event's own zone when it differs),
 * calendar, guests; Accepter, Peut-être and Refuser for an invitation; edit
 * and delete as icons. Delete closes the sheet and hands over to the
 * "Annuler" toast (no dialog); edit swaps the body for the appointment form.
 */
export const EventDetailSheet = ({
  occurrence,
  event,
  ctx,
  calendarName,
  accountId,
  accountEmail,
  onClose,
  onAnswer,
  onDelete,
  onSaved,
  appointmentsApi = defaultAppointmentsApi,
}: {
  occurrence: Occurrence;
  event: CalendarEvent;
  ctx: ViewContext;
  calendarName: string;
  accountId: string;
  accountEmail: string;
  onClose: () => void;
  onAnswer: (eventId: string, status: InvitationAnswer) => Promise<void>;
  onDelete: (eventId: string, title: string) => void;
  onSaved: () => void;
  appointmentsApi?: AppointmentsApi;
}) => {
  const translate = useTranslate();
  const [editing, setEditing] = useState<Editing | null>(null);
  const [busy, setBusy] = useState(false);
  const [answerFailed, setAnswerFailed] = useState(false);

  const untitled = translate("crm.calendar.untitled");
  const title = occurrence.title || untitled;
  const entries = Object.values(event.participants ?? {});
  const me = accountEmail.trim().toLowerCase();
  const mine = entries.find((p) => me !== "" && emailOf(p) === me);
  const isInvitation = mine !== undefined && !mine.roles?.owner;
  const myStatus = mine ? statusOf(mine) : "needs-action";
  const guests: InvitedParticipant[] = entries
    .filter((p) => emailOf(p) !== "")
    .map((p) => ({
      email: emailOf(p),
      name: p.name?.trim() || null,
      status: statusOf(p),
    }));

  // All-day events keep their wall-clock day whatever the display zone.
  const dayZone = occurrence.allDay ? "UTC" : ctx.zone;
  const dayText = new Intl.DateTimeFormat(ctx.locale, {
    timeZone: dayZone,
    dateStyle: "full",
  }).format(occurrence.startMs);
  const range = occurrence.allDay
    ? translate("crm.calendar.all_day")
    : `${timeText(occurrence.startMs, ctx)} - ${timeText(occurrence.endMs, ctx)}`;
  const own = event.timeZone;
  const zoneLine =
    own &&
    !occurrence.allDay &&
    !event.showWithoutTime &&
    own !== ctx.zone &&
    isValidZone(own)
      ? translate("crm.calendar.detail.other_zone", {
          time: clockIn(occurrence.startMs, own, ctx.locale),
          place: zonePlace(own, ctx.locale),
          mine: timeText(occurrence.startMs, ctx),
        })
      : null;

  const answer = async (status: InvitationAnswer) => {
    setBusy(true);
    setAnswerFailed(false);
    try {
      await onAnswer(event.id, status);
    } catch {
      setAnswerFailed(true);
    } finally {
      setBusy(false);
    }
  };

  const edit = () => {
    if (!event.uid) {
      setEditing({ state: "failed" });
      return;
    }
    setEditing({ state: "loading" });
    appointmentsApi
      .get(accountId, event.uid)
      .then((appointment) => setEditing({ state: "ready", appointment }))
      .catch(() => setEditing({ state: "failed" }));
  };

  return (
    <FormDrawer open onOpenChange={(open) => !open && onClose()}>
      <div className="box-content flex min-h-14 shrink-0 items-center gap-1 border-b py-2 pr-13 pl-4">
        {editing ? (
          <IconAction
            action="back"
            label={translate("crm.calendar.detail.back")}
            className="-ml-2 shrink-0"
            onClick={() => setEditing(null)}
          />
        ) : null}
        <DrawerTitle className="min-w-0 flex-1 text-xl leading-tight font-semibold tracking-tight break-words">
          {title}
        </DrawerTitle>
      </div>

      {editing === null ? (
        <>
          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
            <dl className="flex flex-col gap-4 text-sm">
              <Row icon={Clock} label={translate("crm.calendar.detail.when")}>
                <p className="first-letter:uppercase">{dayText}</p>
                <p className="tabular-nums font-medium">{range}</p>
                {zoneLine ? (
                  <p className="tabular-nums text-muted-foreground">
                    {zoneLine}
                  </p>
                ) : null}
              </Row>
              <Row
                icon={CalendarDays}
                label={translate("crm.calendar.detail.calendar")}
              >
                <span className="flex items-center gap-2">
                  <span
                    aria-hidden="true"
                    className={cn(
                      "size-2.5 shrink-0 rounded-full",
                      toneOf(ctx, occurrence.calendarId).dot,
                    )}
                  />
                  <span className="min-w-0 truncate">{calendarName}</span>
                </span>
              </Row>
              {guests.length > 0 ? (
                <Row
                  icon={Users}
                  label={translate("crm.calendar.detail.guests")}
                >
                  <InvitationStatus participants={guests} />
                </Row>
              ) : null}
            </dl>
            {isInvitation ? (
              <section
                aria-label={translate("crm.calendar.detail.your_answer")}
                className="flex flex-col gap-2 rounded-xl bg-muted/50 p-3"
              >
                <h3 className="text-xs font-semibold text-muted-foreground">
                  {translate("crm.calendar.detail.your_answer")}
                </h3>
                <div className="flex gap-2">
                  {ANSWERS.map(({ status, key, action }) => (
                    <IconAction
                      key={status}
                      action={action}
                      label={translate(`crm.calendar.${key}`)}
                      variant={myStatus === status ? "secondary" : "ghost"}
                      aria-pressed={myStatus === status}
                      disabled={busy}
                      onClick={() => void answer(status)}
                    />
                  ))}
                </div>
                {answerFailed ? (
                  <p role="alert" className="text-xs text-destructive">
                    {translate("crm.calendar.answer_failed")}
                  </p>
                ) : null}
              </section>
            ) : null}
          </div>
          <div className="flex shrink-0 items-center justify-end gap-2 border-t border-border/60 p-4">
            {isInvitation ? null : (
              <IconAction
                action="edit"
                label={translate("crm.calendar.detail.edit")}
                onClick={edit}
              />
            )}
            <IconAction
              action="trash"
              tone="destructive"
              label={translate("crm.calendar.detail.delete")}
              onClick={() => {
                onDelete(event.id, title);
                onClose();
              }}
            />
          </div>
        </>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-4">
          {editing.state === "loading" ? (
            <p role="status" className="text-sm text-muted-foreground">
              {translate("crm.calendar.detail.loading_edit")}
            </p>
          ) : editing.state === "failed" ? (
            <p role="alert" className="text-sm">
              {translate("crm.calendar.detail.cannot_edit")}
            </p>
          ) : (
            <AppointmentEditor
              accountId={accountId}
              appointment={editing.appointment}
              api={appointmentsApi}
              onSaved={() => {
                onSaved();
                onClose();
              }}
            />
          )}
        </div>
      )}
    </FormDrawer>
  );
};
