import { issueActor, type Actor, type ActorRole } from "../src/auth/actor.ts";

/**
 * Test-only Actor maker, in place of `authorizeOperator` (which only
 * book-cli.ts may import). Production code gets an Actor from the guard.
 */
export function makeTestActor(
  role: ActorRole = "super-admin",
  subject = "test-actor",
): Actor {
  return issueActor({ subject, role });
}
