/** The tabs of the contact hub on a phone; the desktop shows them as zones. */
export const HUB_TABS = ["thread", "deals", "tasks", "files", "infos"] as const;
export type HubTab = (typeof HUB_TABS)[number];

export const DEFAULT_HUB_TAB: HubTab = "thread";

/** Addresses written before the hub (`?tab=notes|tasks|details`) keep working. */
const LEGACY_TABS: Record<string, HubTab> = {
  notes: "thread",
  tasks: "tasks",
  details: "infos",
};

export const parseHubTab = (raw: string | null): HubTab => {
  if (raw && (HUB_TABS as readonly string[]).includes(raw)) {
    return raw as HubTab;
  }
  return (raw && LEGACY_TABS[raw]) || DEFAULT_HUB_TAB;
};

export const CONTACTS_PATH = "/contacts";

/**
 * Where the back icon goes: the `from` address of the page that linked here
 * when it is a path inside the app, else the contact list.
 */
export const hubBackTarget = (from: string | null): string =>
  from && from.startsWith("/") && !from.startsWith("//") ? from : CONTACTS_PATH;

/**
 * Prefix of every timeline query of one contact (the pages, the last-exchange
 * line). The composer's optimistic bubble (HUB-19) writes under it and the
 * event channel (HUB-22) invalidates it.
 */
export const hubTimelineKey = (contactId: number | string) =>
  ["hub", "timeline", String(contactId)] as const;

/** Query keys the composer (HUB-19) adds to the hub. */
export const hubKeys = {
  all: ["hub"] as const,
  timeline: hubTimelineKey,
  /** Optimistic bubbles of the messages sent from the composer. */
  outbox: (contactId: number | string) =>
    ["hub", "outbox", String(contactId)] as const,
  composeContext: (contactId: number | string) =>
    ["hub", "compose-context", String(contactId)] as const,
};
