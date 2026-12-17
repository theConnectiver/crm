export const CALL_OUTCOMES = [
  "answered",
  "no_answer",
  "voicemail",
  "wrong_number",
] as const;

export type CallOutcome = (typeof CALL_OUTCOMES)[number];
