import type { ComponentType } from "react";

import { HubThreadSlot } from "./composer/HubThreadSlot";
import type { HubTab } from "./hubKeys";
import { DealsSection } from "./panel/DealsSection";
import { FilesSection } from "./panel/FilesSection";
import { InfoSection } from "./panel/InfoSection";
import { TasksSection } from "./panel/TasksSection";
import { LastExchange } from "./timeline/LastExchange";

/**
 * The registry of the hub: which component fills each slot. HUB-16 put the
 * timeline in the thread slot (with the interim notes list under it until
 * HUB-18 draws notes as cards); the page itself never changes. `side` is the
 * 320 px zone on a desktop and the "infos" tab on a phone.
 */
export const HUB_SLOTS: Record<HubTab, ComponentType> = {
  thread: HubThreadSlot,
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

/** The presence line under the name in the header ("Dernier échange il y a 2 h"). */
export const HUB_PRESENCE: ComponentType = LastExchange;
