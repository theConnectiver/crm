import { ACCOUNTS } from "./fixture/accounts.ts";
import {
  account,
  anonymous,
  login,
  saveSessions,
  type ActorKey,
} from "./support.ts";

// Runs once before the specs: the super-admin signs in (the CRM creates its
// row from configuration), adopts the two Stalwart accounts through
// Administration, then each account signs in. These cookies are the ones every
// spec file uses; a page sign-in later opens a session of its own and leaves
// them valid (a user keeps up to ten sessions).
export default async function globalSetup(): Promise<void> {
  const health = await anonymous.get("/healthz");
  if (health.status !== 200) {
    throw new Error(
      `the image is not healthy: /healthz answered ${health.status}`,
    );
  }
  const root = await login(account("root"));
  const adopt = await root.post("/api/admin/accounts/adopt", {
    accountIds: ACCOUNTS.filter((a) => a.key !== "root").map((a) => a.id),
  });
  if (adopt.status !== 200) {
    throw new Error(`adopting the accounts answered ${adopt.status}`);
  }
  // Since 08b704a a role-less user is a "Member" (own scope only). These specs
  // exercise shared records between users, so the accounts get "Standard".
  const roles = (await root.get("/api/admin/roles")).json<
    { id: number; name: string }[]
  >();
  const standard = roles.find((r) => r.name === "Standard");
  if (!standard) throw new Error("the Standard role does not exist");
  const members = (await root.get("/api/admin/members")).json<
    { id: number; email: string }[]
  >();
  for (const who of ACCOUNTS.filter((a) => a.key !== "root")) {
    const member = members.find((m) => m.email === who.email);
    if (!member) throw new Error(`${who.email} is not a member`);
    const assigned = await root.call("PUT", `/api/admin/members/${member.id}`, {
      json: { role_id: standard.id, team_id: null },
    });
    if (assigned.status !== 200) {
      throw new Error(`assigning Standard answered ${assigned.status}`);
    }
  }
  const cookies = { root: root.cookie! } as Record<ActorKey, string>;
  for (const who of ACCOUNTS.filter((a) => a.key !== "root")) {
    cookies[who.key] = (await login(who)).cookie!;
  }
  saveSessions(cookies);
}
