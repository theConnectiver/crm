import type { ReaderApi } from "../readerApi";
import { AppointmentSuggestionCard } from "./AppointmentSuggestionCard";
import { InvitationCard } from "./InvitationCard";

/**
 * The cards a message can carry above its body. One line per card, nothing else
 * changes in the reader.
 */
export const ReaderCards = ({
  accountId,
  messageId,
  api,
}: {
  accountId: string;
  messageId: string;
  api?: ReaderApi;
}) => (
  <>
    <InvitationCard accountId={accountId} messageId={messageId} />
    <AppointmentSuggestionCard
      accountId={accountId}
      messageId={messageId}
      readerApi={api}
    />
  </>
);
