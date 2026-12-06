import type { ComponentType } from "react";

import type { CardProps, TimelineKind } from "../timeline/timelineApi";
import { DealStageCard } from "./DealStageCard";
import { LinkCard } from "./LinkCard";
import { NoteCard } from "./NoteCard";
import { TaskCard } from "./TaskCard";

/** The card of each record kind of the timeline (task, deal, note, mail link). */
export const RECORD_CARDS: Partial<
  Record<TimelineKind, ComponentType<CardProps>>
> = {
  deal: DealStageCard,
  link: LinkCard,
  note: NoteCard,
  task: TaskCard,
};
