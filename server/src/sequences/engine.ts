// Sequence engine (CRM-6). Each tick creates the tasks whose day offset is
// reached for active enrollments. It only creates tasks: nothing is sent.
import type { Db } from "../db/open.ts";
import { createRecord } from "../records/service.ts";

const DAY_MS = 86_400_000;

type Due = {
  enrollment_id: number;
  owner_id: number;
  contact_id: number;
  started_at: number;
  step_id: number;
  day_offset: number;
  kind: "task" | "mail_draft";
  text: string;
  draft: string | null;
};

/** Task text of a step: a mail step carries its draft, to be sent by hand. */
export const stepTaskText = (
  kind: Due["kind"],
  text: string,
  draft: string | null,
): string =>
  kind === "mail_draft"
    ? `${text}\n\nBrouillon à valider (rien n'est envoyé) :\n${draft ?? ""}`
    : text;

export function runSequences(db: Db, now: number): void {
  const due = db
    .prepare(
      `select e.id as enrollment_id, e.owner_id, e.contact_id, e.started_at,
              s.id as step_id, s.day_offset, s.kind, s.text, s.draft
       from sequence_enrollments e
       join sequence_steps s on s.sequence_id = e.sequence_id
       where e.status = 'active'
         and e.started_at + s.day_offset * ${DAY_MS} <= ?
         and not exists (select 1 from sequence_runs r
                         where r.enrollment_id = e.id and r.step_id = s.id)
       order by e.id, s.position`,
    )
    .all(now) as Due[];
  const touched = new Set<number>();
  for (const d of due) {
    db.transaction(() => {
      const task = createRecord(
        db,
        "tasks",
        {
          contact_id: d.contact_id,
          text: stepTaskText(d.kind, d.text, d.draft),
          due_date: new Date(
            d.started_at + d.day_offset * DAY_MS,
          ).toISOString(),
        },
        `automation:sequence:${d.enrollment_id}`,
        d.owner_id,
      );
      db.prepare(
        "insert into sequence_runs (enrollment_id, step_id, task_id, created_at) values (?, ?, ?, ?)",
      ).run(d.enrollment_id, d.step_id, task["id"] as number, now);
    })();
    touched.add(d.enrollment_id);
  }
  for (const id of touched) {
    db.prepare(
      `update sequence_enrollments set status = 'completed', stopped_at = ?
       where id = ? and status = 'active' and not exists (
         select 1 from sequence_steps s join sequence_enrollments e on e.sequence_id = s.sequence_id
         where e.id = ? and not exists (select 1 from sequence_runs r where r.enrollment_id = e.id and r.step_id = s.id))`,
    ).run(now, id, id);
  }
}
