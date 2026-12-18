import type { FastifyInstance, FastifyRequest } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import { writeAudit } from "../audit.ts";
import { permissionsSchema, type Permissions } from "../auth/roles.ts";
import type { Db } from "../db/open.ts";
import { HttpError, errorBodySchema } from "../errors.ts";
import { ENTITIES } from "../records/entities.ts";
import { notFound } from "./shared.ts";

const config = { policy: "super-admin" } as const;
const tags = ["roles"];
const errors = {
  400: errorBodySchema,
  401: errorBodySchema,
  403: errorBodySchema,
  404: errorBodySchema,
  409: errorBodySchema,
  429: errorBodySchema,
};
const id = z.coerce.number().int().min(1);
const name = z.string().trim().min(1).max(80);
const role = z.object({
  id: z.number().int(),
  name: z.string(),
  is_default: z.boolean(),
  permissions: z.record(z.string(), z.record(z.string(), z.string())),
  members: z.number().int(),
});
const team = z.object({
  id: z.number().int(),
  name: z.string(),
  members: z.number().int(),
});
const member = z.object({
  id: z.number().int(),
  email: z.string(),
  role: z.string(),
  role_id: z.number().int().nullable(),
  team_id: z.number().int().nullable(),
});

type RoleRow = {
  id: number;
  name: string;
  is_default: number;
  permissions: string;
  members: number;
};
const toRole = (row: RoleRow) => ({
  id: row.id,
  name: row.name,
  is_default: row.is_default === 1,
  permissions: JSON.parse(row.permissions) as Permissions,
  members: row.members,
});

/** Own and team scopes need a row owner: an entity without owner_id only takes "all". */
function requireOwnedScopes(permissions: Permissions): void {
  for (const [entity, rights] of Object.entries(permissions)) {
    if (entity === "*") continue;
    const found = (
      ENTITIES as Record<string, { columns: object; ownerColumn?: string }>
    )[entity];
    if (found && (found.ownerColumn ?? "owner_id") in found.columns) continue;
    for (const [op, scope] of Object.entries(rights ?? {})) {
      if (scope !== "all") {
        throw new HttpError(
          400,
          `${entity}.${op}: ${entity} has no owner, only the scope "all" applies`,
        );
      }
    }
  }
}

/**
 * Teams and roles (CRM-7), super-admin only. Every change writes an audit row
 * in the same transaction (entities "roles", "teams" and "users" for an assignment).
 */
export async function roleRoutes(
  app: FastifyInstance,
  deps: {
    db: Db;
    actorOf: (request: FastifyRequest) => string | null;
  },
): Promise<void> {
  const { db, actorOf } = deps;
  const r = app.withTypeProvider<ZodTypeProvider>();

  const roleRow = (roleId: number) =>
    db
      .prepare(
        `select r.id, r.name, r.is_default, r.permissions,
           (select count(*) from users u where u.role_id = r.id
              or (u.role_id is null and r.is_default = 1)) as members
         from roles r where r.id = ?`,
      )
      .get(roleId) as RoleRow | undefined;

  r.get(
    "/api/admin/roles",
    {
      config,
      schema: {
        tags,
        summary: "List roles and how many users hold each",
        response: { 200: z.array(role), ...errors },
      },
    },
    async () =>
      (
        db
          .prepare("select id from roles order by is_default desc, name")
          .all() as { id: number }[]
      ).map(({ id: roleId }) => toRole(roleRow(roleId)!)),
  );

  r.post(
    "/api/admin/roles",
    {
      config,
      schema: {
        tags,
        summary: "Create a role",
        description:
          "Permissions per entity (or `*` for the others): read, write and delete each take own, team or all; a missing operation is denied.",
        body: z.strictObject({ name, permissions: permissionsSchema }),
        response: { 201: role, ...errors },
      },
    },
    async (request, reply) => {
      requireOwnedScopes(request.body.permissions);
      const created = db.transaction(() => {
        try {
          const info = db
            .prepare(
              "insert into roles (name, permissions, created_at) values (?, ?, ?)",
            )
            .run(
              request.body.name,
              JSON.stringify(request.body.permissions),
              Date.now(),
            );
          const row = toRole(roleRow(Number(info.lastInsertRowid))!);
          writeAudit(db, {
            actor: actorOf(request),
            action: "create",
            entity: "roles",
            recordId: row.id,
            after: row,
          });
          return row;
        } catch (error) {
          if (String(error).includes("UNIQUE")) {
            throw new HttpError(409, "A role with this name exists.");
          }
          throw error;
        }
      })();
      return reply.status(201).send(created);
    },
  );

  r.patch(
    "/api/admin/roles/:id",
    {
      config,
      schema: {
        tags,
        summary: "Rename a role, change its permissions or make it the default",
        params: z.object({ id }),
        body: z.strictObject({
          name: name.optional(),
          permissions: permissionsSchema.optional(),
          is_default: z.literal(true).optional(),
        }),
        response: { 200: role, ...errors },
      },
    },
    async (request) => {
      const { name: newName, permissions, is_default } = request.body;
      if (permissions) requireOwnedScopes(permissions);
      return db.transaction(() => {
        const before = roleRow(request.params.id);
        if (!before) throw notFound("Role");
        if (is_default) {
          db.prepare(
            "update roles set is_default = 0 where is_default = 1",
          ).run();
        }
        try {
          db.prepare(
            `update roles set name = ?, permissions = ?, is_default = ? where id = ?`,
          ).run(
            newName ?? before.name,
            permissions ? JSON.stringify(permissions) : before.permissions,
            is_default ? 1 : before.is_default,
            before.id,
          );
        } catch (error) {
          if (String(error).includes("UNIQUE")) {
            throw new HttpError(409, "A role with this name exists.");
          }
          throw error;
        }
        const after = toRole(roleRow(before.id)!);
        writeAudit(db, {
          actor: actorOf(request),
          action: "update",
          entity: "roles",
          recordId: before.id,
          before: toRole(before),
          after,
        });
        return after;
      })();
    },
  );

  r.delete(
    "/api/admin/roles/:id",
    {
      config,
      schema: {
        tags,
        summary: "Delete a role; its users fall back to the default role",
        params: z.object({ id }),
        response: { 200: role, ...errors },
      },
    },
    async (request) =>
      db.transaction(() => {
        const before = roleRow(request.params.id);
        if (!before) throw notFound("Role");
        if (before.is_default === 1) {
          throw new HttpError(409, "The default role cannot be deleted.");
        }
        db.prepare("update users set role_id = null where role_id = ?").run(
          before.id,
        );
        db.prepare("delete from roles where id = ?").run(before.id);
        writeAudit(db, {
          actor: actorOf(request),
          action: "delete",
          entity: "roles",
          recordId: before.id,
          before: toRole(before),
        });
        return toRole(before);
      })(),
  );

  const teamRow = (teamId: number) =>
    db
      .prepare(
        `select t.id, t.name, (select count(*) from users u where u.team_id = t.id) as members
         from teams t where t.id = ?`,
      )
      .get(teamId) as z.infer<typeof team> | undefined;

  r.get(
    "/api/admin/teams",
    {
      config,
      schema: {
        tags,
        summary: "List teams",
        response: { 200: z.array(team), ...errors },
      },
    },
    async () =>
      db
        .prepare(
          `select t.id, t.name, (select count(*) from users u where u.team_id = t.id) as members
           from teams t order by t.name`,
        )
        .all() as z.infer<typeof team>[],
  );

  r.post(
    "/api/admin/teams",
    {
      config,
      schema: {
        tags,
        summary: "Create a team",
        body: z.strictObject({ name }),
        response: { 201: team, ...errors },
      },
    },
    async (request, reply) => {
      const created = db.transaction(() => {
        try {
          const info = db
            .prepare("insert into teams (name, created_at) values (?, ?)")
            .run(request.body.name, Date.now());
          const row = teamRow(Number(info.lastInsertRowid))!;
          writeAudit(db, {
            actor: actorOf(request),
            action: "create",
            entity: "teams",
            recordId: row.id,
            after: row,
          });
          return row;
        } catch (error) {
          if (String(error).includes("UNIQUE")) {
            throw new HttpError(409, "A team with this name exists.");
          }
          throw error;
        }
      })();
      return reply.status(201).send(created);
    },
  );

  r.patch(
    "/api/admin/teams/:id",
    {
      config,
      schema: {
        tags,
        summary: "Rename a team",
        params: z.object({ id }),
        body: z.strictObject({ name }),
        response: { 200: team, ...errors },
      },
    },
    async (request) =>
      db.transaction(() => {
        const before = teamRow(request.params.id);
        if (!before) throw notFound("Team");
        try {
          db.prepare("update teams set name = ? where id = ?").run(
            request.body.name,
            before.id,
          );
        } catch (error) {
          if (String(error).includes("UNIQUE")) {
            throw new HttpError(409, "A team with this name exists.");
          }
          throw error;
        }
        const after = teamRow(before.id)!;
        writeAudit(db, {
          actor: actorOf(request),
          action: "update",
          entity: "teams",
          recordId: before.id,
          before,
          after,
        });
        return after;
      })(),
  );

  r.delete(
    "/api/admin/teams/:id",
    {
      config,
      schema: {
        tags,
        summary: "Delete a team; its members stay, with no team",
        params: z.object({ id }),
        response: { 200: team, ...errors },
      },
    },
    async (request) =>
      db.transaction(() => {
        const before = teamRow(request.params.id);
        if (!before) throw notFound("Team");
        db.prepare("update users set team_id = null where team_id = ?").run(
          before.id,
        );
        db.prepare("delete from teams where id = ?").run(before.id);
        writeAudit(db, {
          actor: actorOf(request),
          action: "delete",
          entity: "teams",
          recordId: before.id,
          before,
        });
        return before;
      })(),
  );

  const memberRow = (userId: number) =>
    db
      .prepare(
        "select id, email, role, role_id, team_id from users where id = ?",
      )
      .get(userId) as z.infer<typeof member> | undefined;

  r.get(
    "/api/admin/members",
    {
      config,
      schema: {
        tags,
        summary: "List CRM users with their role and team",
        response: { 200: z.array(member), ...errors },
      },
    },
    async () =>
      db
        .prepare(
          "select id, email, role, role_id, team_id from users order by email",
        )
        .all() as z.infer<typeof member>[],
  );

  r.put(
    "/api/admin/members/:id",
    {
      config,
      schema: {
        tags,
        summary: "Assign a role and a team to a user",
        description:
          "A null role means the default role. The super-admin always has every right.",
        params: z.object({ id }),
        body: z.strictObject({
          role_id: z.number().int().min(1).nullable(),
          team_id: z.number().int().min(1).nullable(),
        }),
        response: { 200: member, ...errors },
      },
    },
    async (request) =>
      db.transaction(() => {
        const before = memberRow(request.params.id);
        if (!before) throw notFound("User");
        const { role_id, team_id } = request.body;
        if (role_id !== null && !roleRow(role_id)) {
          throw new HttpError(400, "role_id: no such role");
        }
        if (team_id !== null && !teamRow(team_id)) {
          throw new HttpError(400, "team_id: no such team");
        }
        db.prepare(
          "update users set role_id = ?, team_id = ? where id = ?",
        ).run(role_id, team_id, before.id);
        const after = memberRow(before.id)!;
        writeAudit(db, {
          actor: actorOf(request),
          action: "update",
          entity: "users",
          recordId: before.id,
          before,
          after,
        });
        return after;
      })(),
  );
}
