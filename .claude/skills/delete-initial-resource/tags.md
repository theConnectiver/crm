# Deleting `tags`

The simplest of the five: `tags` is a **field** (`number[]`) on `Contact` plus a small standalone `tags` folder. No shared subsystem, no config prop, no aggregated column.

## Frontend specifics
- Tag-only components under `contacts/` — delete outright: `TagsList.tsx`, `TagsListEdit.tsx`, `BulkTagButton.tsx` (+ `TagsListEdit.test.tsx`, `TagBadgeContrast.test.tsx`). The standalone `tags/` folder (`TagsPage.tsx`, dialogs, `useTags.ts`) is removed by the script. Clean their consumers (`ContactAside`, `ContactListContent`, `ContactList`, `ContactListFilter`, `ContactGridCell`).
- The `contacts.tags` field lives in `contactModel.ts`, `useContactImport.tsx`, `providers/commons/mergeContacts.ts`, the FakeRest generators (`dataGenerator/contacts.ts` + `tags.ts` + `index.ts` + `types.ts`), the stories/tests (`ContactList.stories.tsx`, `ContactList.test.tsx`, `StoryWrapper.tsx`), and the sample CSVs (`contacts_export.csv`, `test-data/contacts.csv`).
- i18n: drop the tag keys in `providers/commons/messages/crm-contacts.en.ts` + `crm-contacts.fr.ts` and the `englishCrmMessages.ts`/`frenchCrmMessages.ts` blocks (both catalogs — see SKILL.md).

## Backend
- Add a new migration (never edit an applied one) dropping the `tags` table and `contacts.tags`, and updating `contacts_summary` (`0001_core.sql`, `0004_views.sql`). Remove `tags` from `server/src/records/entities.ts`, `routes.ts`, `query.ts`, `server/src/contacts/merge.ts` (tag union on merge), `server/src/mcp/descriptions.ts`, and the tests `server/test/contacts-tags-filter.test.ts`, `contacts-merge.test.ts`, `records-api.test.ts`.


## grep — benign matches to leave
- `tags` matches `stage` — filter it out (`grep -viE "stage"`).
