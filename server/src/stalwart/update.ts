import type { ContactCard, JmapClient } from "./client.ts";
import {
  JmapConflictError,
  JmapMethodError,
  JmapProtocolError,
} from "./errors.ts";
import { throwOnSetFailures } from "./client.ts";
import { applyMirror, diffCards, type MirrorInput } from "./mapping.ts";

/**
 * Apply a partial CRM write to one Stalwart card: read it, compute a by-path
 * patch, send it with `ifInState` set to the state that was read. On
 * `stateMismatch` the card is read again and the write retried once.
 * Returns false when nothing needed to change.
 */
export async function updateContact(
  client: Pick<JmapClient, "getContacts" | "setContacts">,
  id: string,
  input: MirrorInput,
): Promise<boolean> {
  let firstRead: ContactCard | undefined;
  for (let attempt = 0; attempt < 2; attempt++) {
    const read = await client.getContacts([id]);
    const card: ContactCard | undefined = read.list[0];
    if (!card)
      throw new JmapProtocolError(`Contact ${id} not found on Stalwart`);
    firstRead ??= card;
    const patch = withoutLateRemovals(
      diffCards(card, applyMirror(card, input)),
      firstRead,
    );
    if (Object.keys(patch).length === 0) return false;
    try {
      throwOnSetFailures(
        await client.setContacts({
          update: { [id]: patch },
          ifInState: read.state,
        }),
      );
      return true;
    } catch (error) {
      if (!(
        error instanceof JmapMethodError && error.type === "stateMismatch"
      )) {
        throw error;
      }
    }
  }
  throw new JmapConflictError(id);
}

/**
 * A removal only counts if the entry was in the card at the first read: an
 * entry that appeared on Stalwart since (seen on a retry) was never part of the
 * CRM list, so its absence from that list is not a removal.
 */
function withoutLateRemovals(
  patch: Record<string, unknown>,
  firstRead: ContactCard,
): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(patch).filter(([path, value]) => {
      const [prop, entry, field] = path.split("/");
      if (value !== null || prop === undefined || entry === undefined || field)
        return true;
      const map = firstRead[prop];
      return typeof map === "object" && map !== null && entry in map;
    }),
  );
}
