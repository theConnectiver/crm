import {
  PARTICIPANT_STATUS_LABEL,
  type ParticipantStatus,
} from "./participantStatus";

export type InvitedParticipant = {
  email: string;
  name: string | null;
  status: ParticipantStatus;
};

/** Who was invited to an appointment and what each one answered. */
export const InvitationStatus = ({
  participants,
}: {
  participants: InvitedParticipant[];
}) =>
  participants.length === 0 ? (
    <p className="text-sm text-muted-foreground">Aucun invité.</p>
  ) : (
    <ul className="flex flex-col divide-y text-sm" aria-label="Invités">
      {participants.map((p) => (
        <li
          key={p.email}
          className="flex items-baseline justify-between gap-3 py-1.5"
        >
          <span className="min-w-0 truncate">
            {p.name ? `${p.name} · ${p.email}` : p.email}
          </span>
          <span className="shrink-0 text-muted-foreground">
            {PARTICIPANT_STATUS_LABEL[p.status]}
          </span>
        </li>
      ))}
    </ul>
  );
