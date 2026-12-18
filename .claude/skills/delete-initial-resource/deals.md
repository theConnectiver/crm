# Deleting `deals`

`deals` owns the `deals` + `deal_notes` tables but is woven into **two shared subsystems** (notes, activity log), adds an aggregated `nb_deals` to `companies_summary`, ships **three** config props plus a non-eponymous one, and has a custom dataProvider method — so it fans out almost as wide as a column removal.

## Frontend specifics
- **Shared subsystems** — narrow the notes union to `"contacts"` and the activity-log union to drop `"deal"`; prune the `=== "deals"`/`deal_id`/`DealNote` branches (the `=== "contacts"` checks stay valid). Delete `ActivityLogDealCreated.tsx` + `ActivityLogDealNoteCreated.tsx` outright; drop `getNewDealsAndNotes` in `providers/commons/activity.ts` and `DEAL_CREATED`/`DEAL_NOTE_CREATED` + `ActivityDeal*` in `consts.ts`/`types.ts`. Drop the `"deals"` reference test in `NoteInputs.test.tsx`.
- **Config props** — `dealStages`/`dealCategories`/`dealPipelineStatuses` **plus `currency`**, which is deal-scoped but NOT named after the resource (it lived in the Deals `<Card>`; readers are `DealsChart`/`DealsPipeline`/`CompanyShow`'s deal iterator). Removing `currency` is a judgement call — flag it. Check for a `validateItemsInUse` helper and its `crm.settings.validation` i18n block; delete them if present.
- **Custom method** — `unarchiveDeal(deal)` in **both** providers (`providers/http/dataProvider.ts`, `providers/fakerest/dataProvider.ts`; drops from `CrmDataProvider` automatically via the HTTP provider's return type).
- **Wrapper components** outside the folder: `dashboard/CockpitDeals.tsx`, `dashboard/useDealsToAct.ts` (delete outright); `Cockpit.tsx`, `Dashboard.tsx` and `useHomeCounts.ts` read deals — remove both the import and the JSX/count sites.
- **`nb_deals` readers** (invisible to `\bdeals?\b` grep): `companies/CompanyShow.tsx` (deals tab), `companies/CompanyTable.tsx` (count column). `contacts/ContactMergeButton.tsx` shows a `dealsCount` preview.
- i18n: `providers/commons/messages/deals.en.ts` + `deals.fr.ts` (delete both with their index entries), plus `nb_deals`, activity/dashboard/settings keys in the other catalogs; `i18nProvider.test.ts` asserts a `resources.deals.*` key.

## Backend
- Add a new migration (never edit an applied one) dropping `deals` + `deal_notes` and updating `companies_summary` (drop `nb_deals` and the deals join). Initial schema: `0001_core.sql`, `0004_views.sql`.
- Remove `deals` from `server/src/records/entities.ts` (entity, `deal_id` relations, `companies_summary.nb_deals`), `search.ts`, `fkScope.ts`, `server/src/search/ftsDocs.ts`, `server/src/hub/timeline.ts`, `server/src/hub/companyHub.ts`, `server/src/contacts/merge.ts` + `references.ts` (deal reassignment on merge), `server/src/reports/forecast.ts` + `routes.ts` (the forecast report is deal-only; delete with `server/test/reports-forecast.test.ts`), and the MCP tools in `server/src/mcp/`. **Flag** the lost forecast report to the user.


## grep — benign matches to leave
- `deals` matches `ideal` (an English comment in `RelativeDate.tsx`) and the French `affaires`/`Chiffre d'affaires` (= revenue, not a deal, in `frenchCrmMessages.ts`) — filter them out and don't blind-delete French lines.
