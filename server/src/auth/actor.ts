// The Actor: proof that the authorization guard accepted a caller. The
// Stalwart administration client takes an Actor and nothing else, so no code
// path can reach Stalwart with the administration key without a decision.
//
// The authorization guard (auth/guard.ts) is the only producer: only that file
// may import `issueActor` (enforced by ESLint and test/stalwart-admin-key.test.ts).

declare const actorBrand: unique symbol;

export type ActorRole = "super-admin" | "user";

/** Branded: an object literal or a cast `{} as Actor` is not accepted at runtime. */
export type Actor = {
  readonly [actorBrand]: true;
  /** Stable id of the CRM user behind the request (for audit and logs). */
  readonly subject: string;
  readonly role: ActorRole;
};

const issued = new WeakSet<object>();

/** Only auth/guard.ts calls this, once a policy has accepted the caller. */
export function issueActor(init: { subject: string; role: ActorRole }): Actor {
  if (init.subject.length === 0) throw new TypeError("Actor needs a subject");
  const actor = Object.freeze({
    subject: init.subject,
    role: init.role,
  }) as unknown as Actor;
  issued.add(actor);
  return actor;
}

/** True only for an object returned by `issueActor`. */
export function isMintedActor(value: unknown): value is Actor {
  return typeof value === "object" && value !== null && issued.has(value);
}
