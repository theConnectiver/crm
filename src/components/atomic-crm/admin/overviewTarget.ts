import type { TodoItem } from "./serverApi";

/** Where "Ouvrir" leads for each kind of item. */
export type OpenTarget =
  { tab: "domains"; domain: string; dtab: "dkim" | "mx" } | { tab: "queue" };

export const targetOf = (item: TodoItem): OpenTarget =>
  item.kind === "domain-without-dkim"
    ? { tab: "domains", domain: item.subjectId, dtab: "dkim" }
    : item.kind === "domain-without-mx"
      ? { tab: "domains", domain: item.subjectId, dtab: "mx" }
      : { tab: "queue" };
