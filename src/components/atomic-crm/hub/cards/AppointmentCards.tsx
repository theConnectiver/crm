import { useLocaleState, useTranslate } from "ra-core";

import { IconActionLink } from "../../misc/IconAction";
import type { CardProps, OtherItem } from "../timeline/timelineApi";
import { appointmentState, formatWhen } from "./appointmentFormat";
import { RecordCard } from "./RecordCard";
import { asText } from "./recordFields";

/**
 * An appointment of the contact as a card: title, day and hour, and its state
 * (tentative, confirmed, past); one icon opens it in the Agenda. Another user's
 * appointment shows its date and its owner only: the server sends neither its
 * title nor its id. Only the event items of the timeline reach it.
 */
export const AppointmentCard = ({ item }: CardProps) =>
  item.kind === "event" ? <AppointmentCardView item={item} /> : null;

const AppointmentCardView = ({ item }: { item: OtherItem }) => {
  const translate = useTranslate();
  const [locale = "fr"] = useLocaleState();
  const mine = item.mine === true;
  const when = formatWhen(item.ts, locale);
  const end = typeof item.end === "number" ? item.end : item.ts;
  const state = appointmentState(end, item.status, Date.now());
  // The server masks the e-mail of an owner outside the caller's users scope.
  const owner =
    asText(item.ownerEmail) ?? translate("crm.ownership.owner_hidden");
  const title = asText(item.title) ?? "";
  const day = new Date(item.ts).toISOString().slice(0, 10);
  const text = mine
    ? title
    : translate("crm.hub.cards.appointment_other", { owner });
  return (
    <RecordCard
      label={translate(
        mine
          ? "crm.hub.cards.appointment_label"
          : "crm.hub.cards.appointment_label_other",
        { title, owner, when },
      )}
    >
      <div className="min-w-0 flex-1 py-2.5 md:py-1.5">
        <div className="break-words font-medium">{text}</div>
        <div className="break-words text-muted-foreground">{when}</div>
        {mine ? (
          <div className="text-xs text-muted-foreground">
            {translate(`crm.hub.cards.appointment_state_${state}`)}
          </div>
        ) : null}
      </div>
      {mine ? (
        <IconActionLink
          action="open"
          label={translate("crm.hub.cards.appointment_open")}
          to={`/calendar?date=${day}&event=${encodeURIComponent(item.id)}`}
        />
      ) : null}
    </RecordCard>
  );
};
