import type { ComponentType } from "react";

import { MailBubble } from "../timeline/MailBubble";
import type { CardProps, TimelineKind } from "../timeline/timelineApi";
import { AppointmentCard } from "./AppointmentCards";
import { DetectedCard } from "./DetectedCard";
import { InvitationCard } from "./InvitationCard";
import { RECORD_CARDS } from "./recordCards";

/**
 * Which component draws each kind of timeline item. HUB-17 (appointment and
 * invitation cards) and HUB-18 (task, deal stage, note and link cards) append
 * one line each. A kind without an entry is neither requested nor drawn.
 */
export const CARD_RENDERERS: Partial<
  Record<TimelineKind, ComponentType<CardProps>>
> = {
  mail: MailBubble,
  event: AppointmentCard,
  invitation: InvitationCard,
  detected: DetectedCard,
  ...RECORD_CARDS,
};
