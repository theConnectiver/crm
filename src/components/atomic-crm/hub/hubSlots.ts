import type { ComponentType } from "react";

import { HubAside } from "./HubAside";
import {
  InterimDealsSlot,
  InterimFilesSlot,
  InterimTasksSlot,
  InterimThreadSlot,
} from "./interimSlots";
import type { HubTab } from "./hubKeys";

/**
 * The registry of the hub: which component fills each slot. HUB-16 onward
 * replace the interim entries (the existing contact components) one by one;
 * the page itself never changes. `side` is the 320 px zone on a desktop and
 * the "infos" tab on a phone.
 */
export const HUB_SLOTS: Record<HubTab, ComponentType> = {
  thread: InterimThreadSlot,
  deals: InterimDealsSlot,
  tasks: InterimTasksSlot,
  files: InterimFilesSlot,
  infos: HubAside,
};

/** Message keys of the tab names. */
export const HUB_TAB_LABELS: Record<HubTab, string> = {
  thread: "crm.hub.tabs.thread",
  deals: "crm.hub.tabs.deals",
  tasks: "crm.hub.tabs.tasks",
  files: "crm.hub.tabs.files",
  infos: "crm.hub.tabs.infos",
};
