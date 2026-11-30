import { REPLY_MODES, type ReplyMode } from "./composeApi";
import type { ComposeStart } from "./Composer";

/** Values of the `compose` address parameter: what a link to the composer says. */
export const composeParam = {
  new: "new",
  draft: (id: string) => `draft:${id}`,
  reply: (mode: ReplyMode, emailId: string) => `reply:${mode}:${emailId}`,
};

const ID = /^[A-Za-z0-9_-]{1,64}$/;

export function parseComposeParam(raw: string | null): ComposeStart | null {
  if (raw === composeParam.new) return { kind: "new" };
  const [kind, a, b] = (raw ?? "").split(":");
  if (kind === "draft" && a && ID.test(a)) return { kind: "draft", id: a };
  if (
    kind === "reply" &&
    (REPLY_MODES as readonly string[]).includes(a ?? "") &&
    b &&
    ID.test(b)
  ) {
    return { kind: "reply", mode: a as ReplyMode, emailId: b };
  }
  return null;
}
