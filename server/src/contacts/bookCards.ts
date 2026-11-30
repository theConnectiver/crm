import type { StalwartAdminClient } from "../stalwart/admin/index.ts";
import {
  parseSetFailures,
  type ContactCard,
  type GetResult,
  type JmapClient,
  type JsonObject,
  type SetRequest,
  type SetResult,
} from "../stalwart/client.ts";
import { JmapProtocolError } from "../stalwart/errors.ts";

/** The two card calls the write-through needs, on one Stalwart account. */
export type CardStore = Pick<JmapClient, "getContacts" | "setContacts">;

const isObject = (value: unknown): value is JsonObject =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const stringList = (value: unknown, what: string): string[] => {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.some((v) => typeof v !== "string")) {
    throw new JmapProtocolError(`Invalid JMAP answer: ${what}`);
  }
  return value as string[];
};

/**
 * Card reads and writes through the administration client, bound to an
 * authorized actor by the caller (`stalwartAs(actor)`), on the account that
 * holds the shared book (ADR-012). The raw key never appears here.
 */
export function cardStore(
  admin: StalwartAdminClient,
  accountId: string,
): CardStore {
  return {
    async getContacts(ids): Promise<GetResult<ContactCard>> {
      const answer = await admin.contacts("ContactCard/get", {
        accountId,
        ids: [...ids],
      });
      const list = Array.isArray(answer.list) ? answer.list : [];
      if (list.some((c) => !isObject(c) || typeof c.id !== "string")) {
        throw new JmapProtocolError("Invalid JMAP answer: card without id");
      }
      if (typeof answer.state !== "string") {
        throw new JmapProtocolError("Invalid JMAP answer: state");
      }
      return {
        state: answer.state,
        list: list as ContactCard[],
        notFound: stringList(answer.notFound, "notFound"),
      };
    },
    async setContacts(request: SetRequest): Promise<SetResult> {
      const r = await admin.contacts("ContactCard/set", {
        accountId,
        ...request,
      });
      const updated: Record<string, JsonObject | null> = {};
      if (isObject(r.updated)) {
        for (const [id, v] of Object.entries(r.updated)) {
          updated[id] = isObject(v) ? v : null;
        }
      }
      return {
        oldState: typeof r.oldState === "string" ? r.oldState : "",
        newState: typeof r.newState === "string" ? r.newState : "",
        created: isObject(r.created)
          ? (r.created as Record<string, JsonObject>)
          : {},
        updated,
        destroyed: stringList(r.destroyed, "destroyed"),
        notCreated: parseSetFailures(r.notCreated),
        notUpdated: parseSetFailures(r.notUpdated),
        notDestroyed: parseSetFailures(r.notDestroyed),
      };
    },
  };
}
