import { InvitationCard } from "./InvitationCard";

/**
 * The cards a message can carry above its body. One line per card: INT-7 adds
 * the appointment suggestion here, nothing else changes in the reader.
 */
export const ReaderCards = ({
  accountId,
  messageId,
}: {
  accountId: string;
  messageId: string;
}) => <InvitationCard accountId={accountId} messageId={messageId} />;
