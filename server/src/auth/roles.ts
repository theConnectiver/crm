import { z } from "zod";
import type { Db } from "../db/open.ts";
import { ENTITY_NAMES } from "../records/entities.ts";

/** Rights of a role (CRM-7): per entity and operation, how far the user reaches. */
export const OPERATIONS = ["read", "write", "delete"] as const;
export type Operation = (typeof OPERATIONS)[number];
export const SCOPES = ["own", "team", "all"] as const;
export type Scope = (typeof SCOPES)[number];

/** Permission key of every custom object record (the definitions are settings). */
export const OBJECTS = "objects";

/** Entity name, "objects" or "*" (every entity without its own row). A missing operation is denied. */
export const permissionsSchema = z.partialRecord(
  z.union([z.enum(ENTITY_NAMES), z.literal(OBJECTS), z.literal("*")]),
  z.object({
    read: z.enum(SCOPES).optional(),
    write: z.enum(SCOPES).optional(),
    delete: z.enum(SCOPES).optional(),
  }),
);
export type Permissions = z.infer<typeof permissionsSchema>;

/** Views and summaries follow the rights of the entity they show. */
const BASE_ENTITY: Record<string, string> = {
  contacts_summary: "contacts",
  companies_summary: "companies",
  contact_notes_summary: "contact_notes",
  deal_notes_summary: "deal_notes",
};

export type Requirement = { entity: string; op: Operation };

/**
 * What a request may touch for one user. `ownerIds` null means all rows;
 * otherwise only rows whose owner_id is in the list.
 */
export type Grant = { ownerIds: number[] | null };

export type Access = {
  userId: number;
  superAdmin: boolean;
  /** Grant for an entity and operation, or undefined when the role refuses it. */
  grant(entity: string, op: Operation): Grant | undefined;
};

function parseStored(json: string): Permissions {
  const parsed = permissionsSchema.safeParse(JSON.parse(json));
  return parsed.success ? parsed.data : {};
}

/** Access of the CRM user with this email (role, team and rights resolved once per request). */
export function accessOf(db: Db, email: string): Access | undefined {
  const user = db
    .prepare(
      `select u.id, u.role, u.team_id, r.permissions
       from users u
       left join roles r on r.id = coalesce(u.role_id, (select id from roles where is_default = 1))
       where u.email = ?`,
    )
    .get(email.trim().toLowerCase()) as
    | {
        id: number;
        role: string;
        team_id: number | null;
        permissions: string | null;
      }
    | undefined;
  if (!user) return undefined;
  const superAdmin = user.role === "super-admin";
  const permissions = user.permissions ? parseStored(user.permissions) : {};
  let teamIds: number[] | undefined;
  const team = (): number[] => {
    teamIds ??=
      user.team_id === null
        ? [user.id]
        : (
            db
              .prepare("select id from users where team_id = ?")
              .all(user.team_id) as { id: number }[]
          ).map((row) => row.id);
    return teamIds;
  };
  return {
    userId: user.id,
    superAdmin,
    grant(entity, op) {
      if (superAdmin) return { ownerIds: null };
      const name = BASE_ENTITY[entity] ?? entity;
      const scope = (permissions[name as keyof Permissions] ??
        permissions["*"])?.[op];
      // Everyone reads their own users row, whatever the role grants.
      if (scope === undefined)
        return name === "users" && op === "read"
          ? { ownerIds: [user.id] }
          : undefined;
      if (scope === "all") return { ownerIds: null };
      return { ownerIds: scope === "own" ? [user.id] : team() };
    },
  };
}

const ENTITY_ROUTE = /^\/api\/:entity(\/:id)?$/;
const METHOD_OP: Record<string, Operation> = {
  GET: "read",
  POST: "write",
  PATCH: "write",
  DELETE: "delete",
};

/** "*" as an entity: the role must grant the operation on every entity, over all rows. */
export const EVERYTHING = "*";

const read = (...entities: string[]): Requirement[] =>
  entities.map((entity) => ({ entity, op: "read" }));
const write = (...entities: string[]): Requirement[] =>
  entities.map((entity) => ({ entity, op: "write" }));
const everything = (op: Operation): Requirement[] => [
  { entity: EVERYTHING, op },
];

/**
 * The ONE table that maps a non-generic route open to users to the rights it
 * needs (an empty list: the caller's own data, no CRM entity). The guard is
 * the only reader; test/roles.test.ts walks the route registry and pins that every route with
 * a role-checked policy is here or is /api/:entity, and that every other
 * user-facing policy is listed in UNCHECKED_POLICIES with its reason.
 */
export const ROUTE_REQUIREMENTS: Record<string, Requirement[]> = {
  // The log mixes every entity and carries no owner column: the role must read all of them, over all rows.
  "GET /api/activity": read(
    "contacts",
    "companies",
    "deals",
    "contact_notes",
    "deal_notes",
  ),
  "GET /api/mail/accounts": [],
  "GET /api/mail/inboxes/messages": [],
  "GET /api/calendar/accounts": [],
  "GET /api/mail/conversations": [],
  "GET /api/mail/conversations/:key/messages": [],
  "PUT /api/mail/conversations/:key/snooze": [],
  "DELETE /api/mail/conversations/:key/snooze": [],
  "PUT /api/mail/conversations/:key/pin": [],
  "DELETE /api/mail/conversations/:key/pin": [],
  "GET /api/approvals": [],
  "GET /api/approvals/:id": [],
  // The agent events feed (AI-1): the caller's own mail and approvals plus the
  // record events their rights allow; each event is filtered inside the route.
  "GET /api/agent-events": [],
  "GET /api/attachments/:id": read("contact_notes"),
  "POST /api/attachments": write("contact_notes"),
  "DELETE /api/attachments/:id": write("contact_notes"),
  "GET /api/sequences": [],
  "POST /api/sequences": [],
  "PATCH /api/sequences/:id": [],
  "DELETE /api/sequences/:id": [],
  "GET /api/sequences/enrollments": [],
  "POST /api/sequences/:id/enroll": write("tasks"),
  "DELETE /api/sequences/enrollments/:id": write("tasks"),
  "GET /api/automations": [],
  "POST /api/automations": [],
  "PATCH /api/automations/:id": [],
  "GET /api/automations/:id/deliveries": [],
  "GET /api/companies/:id/hub": read("companies"),
  "GET /api/contacts/:id/compose-context": read("contacts"),
  "GET /api/contacts/:id/timeline": read("contacts"),
  "POST /api/contacts/:id/messages": write("contacts"),
  "POST /api/approvals/:id/approve": everything("write"),
  "POST /api/approvals/:id/reject": everything("write"),
  "POST /api/contacts/merge": [
    ...write("contacts"),
    { entity: "contacts", op: "delete" },
  ],
  "POST /api/intake/:id/undo": [],
  "GET /api/intake/prefs": [],
  "PUT /api/intake/prefs": [],
  "GET /api/people": read("contacts"),
  "GET /api/reports/forecast": read("deals"),
  "GET /api/products": read("deals"),
  "POST /api/products": write("deals"),
  "PUT /api/products/:id": write("deals"),
  "DELETE /api/products/:id": [{ entity: "deals", op: "delete" }],
  "GET /api/quotes": read("deals"),
  "GET /api/quotes/:id": read("deals"),
  "GET /api/quotes/:id/pdf": read("deals"),
  "POST /api/quotes": write("deals"),
  "PATCH /api/quotes/:id": write("deals"),
  "DELETE /api/quotes/:id": [{ entity: "deals", op: "delete" }],
  "GET /api/search": read("contacts", "companies", "deals"),
  "GET /api/search/messaging": read("contacts"),
  "GET /api/sync/status": read("contacts"),
  "POST /api/sync/reconcile": write("contacts"),
  "POST /api/sync/repair": write("contacts"),
  "POST /api/undo/:auditId": everything("write"),
  "GET /api/objects": [],
  "GET /api/objects/:key": [],
  "GET /api/objects/:key/records": read(OBJECTS),
  "POST /api/objects/:key/records": write(OBJECTS),
  "GET /api/objects/:key/records/:id": read(OBJECTS),
  "PATCH /api/objects/:key/records/:id": write(OBJECTS),
  "DELETE /api/objects/:key/records/:id": [{ entity: OBJECTS, op: "delete" }],
  "GET /api/meta/entities": [],
  "GET /api/meta/entities/:id": [],
  "GET /api/meta/fields": [],
  "GET /api/meta/fields/:id": [],
  "GET /api/meta/pipelines": [],
  "GET /api/meta/pipelines/:id": [],
  "GET /api/meta/schema/:entity": [],
  "GET /api/meta/stages": [],
  "GET /api/meta/stages/:id": [],
  "GET /api/meta/views": [],
  "GET /api/meta/views/:id": [],
};
for (const kind of ["entities", "fields", "pipelines", "stages", "views"]) {
  ROUTE_REQUIREMENTS[`POST /api/meta/${kind}`] = everything("write");
  ROUTE_REQUIREMENTS[`PATCH /api/meta/${kind}/:id`] = everything("write");
  ROUTE_REQUIREMENTS[`DELETE /api/meta/${kind}/:id`] = everything("delete");
}

/** Policies whose routes need an entry above (or are the generic /api/:entity routes). */
export const ROLE_CHECKED_POLICIES = ["session-or-token", "session-or-oauth"];

/**
 * Policies whose routes skip the role check unless they are listed above, and
 * why. "own-account" and "session" routes act on the caller's own mailbox,
 * calendar, devices and login state, never on CRM records, so even a role with
 * no right at all may use them (the guard already confines :accountId to the
 * caller). Routes of these policies that reach CRM data or run other people's
 * requests (approvals) are in ROUTE_REQUIREMENTS and checked like the rest.
 * test/roles.test.ts fails on any policy that is in neither list.
 */
export const UNCHECKED_POLICIES = ["session", "own-account"];

/** True when a role check applies: a role-checked policy, or a route listed in the table. */
export const isRoleChecked = (
  method: string,
  url: string,
  policy: string | undefined,
): boolean =>
  (policy !== undefined && ROLE_CHECKED_POLICIES.includes(policy)) ||
  `${method} ${url}` in ROUTE_REQUIREMENTS;

/** True for the generic records routes, whose requirement comes from the entity in the URL. */
export const isEntityRoute = (url: string): boolean => ENTITY_ROUTE.test(url);

/**
 * Rights a request needs. Unknown routes of a role-checked policy need
 * everything, so a route nobody classified is never open to a limited role.
 */
export function requirementsFor(
  method: string,
  url: string,
  entity: unknown,
  policy: string | undefined,
): Requirement[] {
  if (isEntityRoute(url)) {
    const op = METHOD_OP[method];
    return typeof entity === "string" && op ? [{ entity, op }] : [];
  }
  const known = ROUTE_REQUIREMENTS[`${method} ${url}`];
  if (known) return known;
  return policy !== undefined && ROLE_CHECKED_POLICIES.includes(policy)
    ? everything("write")
    : [];
}

/**
 * Whether the access satisfies one requirement. With "*" the role must reach
 * every entity over all rows. `allRows` (every route except the generic
 * /api/:entity ones, which filter rows by owner themselves) also demands the
 * scope "all": search, people, reports, hub, sync, merge, send and the like do
 * not filter by owner, so a role limited to own or team rows never reaches them.
 */
export function satisfiesRequirement(
  access: Access,
  need: Requirement,
  allRows = false,
): boolean {
  const names = need.entity === EVERYTHING ? ENTITY_NAMES : [need.entity];
  return names.every((name) => {
    const grant = access.grant(name, need.op);
    return (
      grant !== undefined &&
      ((need.entity !== EVERYTHING && !allRows) || grant.ownerIds === null)
    );
  });
}
