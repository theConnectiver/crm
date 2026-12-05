import type { Db } from "../db/open.ts";

/**
 * Whether anything still points at a contact, whoever owns it: notes, tasks,
 * appointments, deals (a JSON list, no foreign key) and mail links. The
 * guarded delete refuses while this is true, so nothing is cascaded or
 * orphaned.
 */
export function isContactReferenced(db: Db, contactId: number): boolean {
  const row = db
    .prepare(
      `select
         exists (select 1 from contact_notes where contact_id = @id)
         or exists (select 1 from tasks where contact_id = @id)
         or exists (select 1 from appointments where contact_id = @id)
         or exists (select 1 from deals d, json_each(d.contact_ids) j where j.value = @id)
         or exists (select 1 from mail_links where entity_type = 'contact' and entity_id = @id)
         as used`,
    )
    .get({ id: contactId }) as { used: number };
  return row.used === 1;
}
