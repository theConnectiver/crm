# Deleting `tasks`

`tasks` looks standalone (it owns the `tasks` folder + table) but it **adds an aggregated `nb_tasks` column to `contacts_summary`** (which lands on the `Contact` type) and ships a **`taskTypes` config prop** — so it fans out almost like a column removal.

## Frontend specifics
- **`nb_tasks` readers:** `companies/CompanyShow.tsx`, `contacts/ContactListContent.tsx`, `ContactGridCell.tsx`, `contactGrid.ts` (+ tests), `ContactListFilter.tsx` (a `nb_tasks@gt` filter), `ContactMergeButton.tsx`, and the FakeRest provider/generators (which increment/decrement it). **Invisible to `\btasks?\b` grep** — grep `nb_tasks` separately.
- **`taskTypes` config prop** — see SKILL.md "Shapes a resource takes". The Tasks `<Card>` has no `validateItemsInUse`.
- **Wrapper components** outside the folder, delete outright: `contacts/ContactTasksList.tsx`, `dashboard/CockpitTaskRow.tsx`, `dashboard/cockpitTasks.ts`; then clean `Cockpit.tsx`, `Dashboard.tsx`, `useHomeCounts.ts` and the nav entries in `layout/navModel.ts`/`MobileTabBar.tsx`.
- i18n: delete `providers/commons/messages/tasks.en.ts` + `tasks.fr.ts` (with their index entries); drop the `task_count`, `upcoming_tasks`, `filters.tasks`, `settings.tasks` and import-description keys in the other catalogs (both catalogs — see SKILL.md).

## Backend
- Add a new migration (never edit an applied one) dropping the `tasks` table and the `nb_tasks` column of `contacts_summary` (`0001_core.sql`, `0004_views.sql`, `0021_task_owner.sql`).
- Remove `tasks` from `server/src/records/entities.ts`, `routes.ts`, `fkScope.ts`, `search.ts`, `server/src/search/ftsDocs.ts`, `server/src/contacts/merge.ts` + `references.ts`, `server/src/hub/timeline.ts`, `server/src/push/triggers/tasks.ts` and the MCP tools in `server/src/mcp/`, plus `server/test/task-owner.test.ts` and `providers/http/taskOwner.node.test.ts`. **Flag** the lost task push notifications to the user.
