// The Actor: proof that the authorization guard accepted a caller. The
// Stalwart administration client takes an Actor and nothing else, so no code
// path can reach Stalwart with the administration key without a decision.
//
// TEMPORARY: parcel A3 (auth/guard.ts) replaces `mintActor` and becomes the
// only producer. Until then this factory is the stand-in, and only files in
// server/src/auth/ may import it (enforced by test/stalwart-admin-key.test.ts).

declare const actorBrand: unique symbol;

export type ActorRole = "super-admin" | "user";

/** Branded: an object literal or a cast `{} as Actor` is not accepted at runtime. */
export type Actor = {
  readonly [actorBrand]: true;
  /** Stable id of the CRM user behind the request (for audit and logs). */
  readonly subject: string;
  readonly role: ActorRole;
};

const minted = new WeakSet<object>();

/** Stand-in for the A3 guard. Do not import outside server/src/auth/. */
export function mintActor(init: { subject: string; role: ActorRole }): Actor {
  if (init.subject.length === 0) throw new TypeError("Actor needs a subject");
  const actor = Object.freeze({
    subject: init.subject,
    role: init.role,
  }) as unknown as Actor;
  minted.add(actor);
  return actor;
}

/** True only for an object returned by `mintActor` (and later by the guard). */
export function isMintedActor(value: unknown): value is Actor {
  return typeof value === "object" && value !== null && minted.has(value);
}
