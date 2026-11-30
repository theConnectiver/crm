export type ParticipantStatus =
  "accepted" | "declined" | "tentative" | "needs-action";

/** What the person sees for each answer: text, never colour alone. */
export const PARTICIPANT_STATUS_LABEL: Record<ParticipantStatus, string> = {
  accepted: "Accepté",
  declined: "Refusé",
  tentative: "Peut-être",
  "needs-action": "Sans réponse",
};
