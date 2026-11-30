import type { Db } from "../src/db/open.ts";
import type { FakeAdminServer } from "./fixtures/stalwart-admin-server.ts";

export type AuditRow = {
  actor: string | null;
  action: string;
  entity: string;
  cause: string | null;
  before_json: string | null;
  after_json: string | null;
};

export const auditRows = (db: Db, entity: string): AuditRow[] =>
  db
    .prepare(
      "select actor, action, entity, cause, before_json, after_json from audit_log where entity = ? order by id",
    )
    .all(entity) as AuditRow[];

/** Every write to the audit store now fails, as if the disk were full. */
export const breakAuditStore = (db: Db): void => {
  db.exec(
    `create trigger audit_down before insert on audit_log
     begin select raise(abort, 'audit store down'); end`,
  );
};

/** JMAP calls that change something, among the requests the fake received. */
export const writeCalls = (fake: FakeAdminServer): string[] =>
  fake.requests
    .map((r) => JSON.stringify(r.body ?? ""))
    .filter((b) => /"(create|update|destroy)"/.test(b));
