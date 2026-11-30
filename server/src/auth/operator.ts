import { mintActor, type Actor } from "./actor.ts";

// The actor of an operator command (the book migration): a super-admin that is
// not a CRM user. TEMPORARY like `mintActor`: the A3 guard replaces both.

export function operatorActor(): Actor {
  return mintActor({ subject: "operator", role: "super-admin" });
}
