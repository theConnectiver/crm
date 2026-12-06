import { AppointmentSuggestionCard } from "./AppointmentSuggestionCard";
import { InvitationCard } from "./InvitationCard";

/**
 * The cards a message can carry above its body. One line per card, nothing else
 * changes in the reader.
 */
export const ReaderCards = ({
  accountId,
  messageId,
}: {
  accountId: string;
  messageId: string;
}) => (
  <>
    <InvitationCard accountId={accountId} messageId={messageId} />
    <AppointmentSuggestionCard accountId={accountId} messageId={messageId} />
  </>
);
