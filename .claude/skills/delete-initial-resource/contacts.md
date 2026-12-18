# Deleting `contacts`

**The spine of the CRM and the widest deletion of the five.** Notes attach to `contacts | deals`, tasks belong only to contacts, `tags` is a field on `Contact`, companies aggregate `nb_contacts`, deals link `contact_ids`, and the activity-log + JSON-import + merge subsystems all revolve around it. Removing it orphans notes/tasks/tags.

## Confirm cascade scope first
Ask the user how far to cascade — the answer changes the whole job:
- **contacts only** — leave notes/tasks/tags as compiling shells (narrowing the notes union to `"deals"` keeps notes valid as long as deals exists; tasks/tags become orphaned shells), or
- **also delete the now-orphaned subsystems**.
- And whether to touch the backend.

## Frontend specifics
- **Shared subsystems** — narrow the notes union to `"deals"` and the activity-log union to drop `"contact"`. Delete `ActivityLogContactCreated.tsx` + `ActivityLogContactNoteCreated.tsx` outright; drop `getNewContactsAndNotes` in `providers/commons/activity.ts`.
- **Typing landmine:** `DealNote.status` is typed `undefined` (a deliberate ContactNote-compat marker in `types.ts`), so retyping `NoteInputs`'s `useFormContext<ContactNote | DealNote>` down to `<DealNote>` collapses `status` to `never` and `tsc` rejects the status-hydration `setValue("status", …)`. Widen it back with `useFormContext<Omit<DealNote, "status"> & { status?: string }>()`.
- **Contact-only *mobile* note components** (dead once contacts is gone) — delete outright: `NoteCreateSheet.tsx`, `NoteEditSheet.tsx`, `NoteShowPage.tsx`, `NotesIteratorMobile.tsx`, `NoteInputsMobile.tsx` (+ their stories/tests). Drop the `NotesIteratorMobile` re-export from `notes/index.ts` and clean importers (`layout/MobileTabBar.tsx`, the mobile `<Resource name="contacts">` note route in `root/CRM.tsx`).
- **Links to contacts:** `deals.contact_ids` (a selector in `DealInputs.tsx`, a per-deal `<ContactList/>` in `DealShow.tsx` + the standalone `deals/ContactList.tsx` and `deals/DealContactsInput.tsx` to delete, the "create a contact first" gate in `DealEmpty.tsx`) and `tasks.contact_id` (the whole task contact-linking UI: `AddTask`, `Task`, `TaskCreateSheet`, `TaskEditSheet`, `TaskFormContent`'s `selectContact`, the `showContact`/`filterByContact` threading in `TasksIterator`/`TasksListFilter`/`TasksListByDueDate`). Decide per-link: orphaned shell (`contact_ids: Identifier[]`, default `[]`) vs drop.
- **Custom method:** `mergeContacts(sourceId, targetId)` in both providers (FakeRest → `providers/commons/mergeContacts.ts` + test, delete; HTTP → the merge route in `server/src/contacts/mergeRoutes.ts`, see Backend), `contacts`/`contact_notes` + `tasks` `nb_tasks` callbacks in `providers/fakerest/dataProvider.ts`, and the `contacts -> contacts_summary` routing in `providers/http/dataProvider.ts`.
- **Wrapper components** outside the folder: the dashboard widgets that read contacts or contact notes (`dashboard/Cockpit.tsx`, `useHomeCounts.ts`, `Dashboard.tsx`, `MobileDashboard.tsx`) — drop those reads; `misc/ContactOption.tsx` (shared option renderer) — delete outright.
- **JSON importer** is heavily contact-coupled (`importContact`/`importNote` for `contact_notes`, `contactGender`, stats/idsMaps); also `import-sample.json` (drop the contacts + notes sections). `ContactOption.tsx` is a shared option renderer — delete it.
- FakeRest generators: delete `contacts.ts`, `contactNotes.ts`, `finalize.ts` outright; clean `index.ts`/`types.ts`; `deals.ts` (contact_ids), `tasks.ts` (contact_id + nb_tasks), `companies.ts` (nb_contacts seed).
- Layout: `layout/navModel.ts`, `Sidebar.tsx`, `MobileTabBar.tsx`, `paletteDestinations.ts` (nav entries and routes to `/contacts`), `src/test/StoryWrapper.tsx` (`buildContact` + the contacts/contact_notes db keys).

## Backend
- Add a new migration (never edit an applied one) dropping `contacts` + `contact_notes`, the `tasks.contact_id` column (FK + index), `contacts_summary` and the contact FTS entries (`0001_core.sql`, `0003_contact_company_set_null.sql`, `0004_views.sql`, `0026_contact_addresses.sql`, `0041_search_fts.sql`).
- Delete `server/src/contacts/` (`merge.ts`, `mergeRoutes.ts`, `references.ts`, `writeThrough.ts`, `fields.ts`, `addresses.ts`, `bookCards.ts`, `ensureBook.ts`) and its tests (`server/test/contacts-*.test.ts`), then clean `server/src/records/entities.ts`, `routes.ts`, `fkScope.ts`, `search.ts`, `server/src/search/ftsDocs.ts`, `server/src/hub/` (timeline, conversations), `server/src/mail/people/`, `server/src/stalwart/` (address-book sync) and the MCP tools in `server/src/mcp/`. **Flag** the lost mail-to-contact linking and address-book sync to the user.


## grep — benign matches to leave (intentional)
- `resources.companies.field_categories.contact` (a company "Company info" section label in `CompanyInputs.tsx`/`CompanyAside.tsx`, not the contacts resource), the `resource="contacts"` JSDoc examples in `misc/CreateSheet.tsx`/`EditSheet.tsx`, and the now-unused `resources.contacts.*` i18n keys (optional/large — flag, don't force). `server/migrations/` keeps historical references — never edit them.
