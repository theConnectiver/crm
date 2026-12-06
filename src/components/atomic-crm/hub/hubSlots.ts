import type { ComponentType } from "react";

import { InterimThreadSlot } from "./interimSlots";
import type { HubTab } from "./hubKeys";
import { DealsSection } from "./panel/DealsSection";
import { FilesSection } from "./panel/FilesSection";
import { InfoSection } from "./panel/InfoSection";
import { TasksSection } from "./panel/TasksSection";

/**
 * The registry of the hub: which component fills each slot. HUB-16 onward
 * replace the interim entries (the existing contact components) one by one;
 * the page itself never changes. `side` is the 320 px zone on a desktop and
 * the "infos" tab on a phone.
 */
export const HUB_SLOTS: Record<HubTab, ComponentType> = {
  thread: InterimThreadSlot,
  deals: DealsSection,
  tasks: TasksSection,
  files: FilesSection,
  infos: InfoSection,
};

/** Message keys of the tab names. */
export const HUB_TAB_LABELS: Record<HubTab, string> = {
  thread: "crm.hub.tabs.thread",
  deals: "crm.hub.tabs.deals",
  tasks: "crm.hub.tabs.tasks",
  files: "crm.hub.tabs.files",
  infos: "crm.hub.tabs.infos",
};
