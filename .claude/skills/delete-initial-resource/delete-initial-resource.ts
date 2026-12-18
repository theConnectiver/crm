// Run with `node .claude/skills/delete-initial-resource/delete-initial-resource.ts`
// (Node >= 22.18 strips TypeScript types natively; on older Node use `npx -y tsx <...>`).
// `process` is declared locally because this standalone script lives outside the
// project's tsconfig and so doesn't pick up the global @types/node.
declare const process: {
  cwd(): string;
  argv: string[];
  exit(code?: number): never;
};
import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";

// ================================ CONSTANTS ================================
const initialResource = [
  "contacts",
  "companies",
  "deals",
  "tags",
  "tasks",
] as const;
const dependentFiles: ResourceFiles = {
  companies: [
    "src/components/atomic-crm/dataImport/useCompanyImport.ts",
    "src/components/atomic-crm/dataImport/companies_sample.csv",
    "src/components/atomic-crm/dataImport/useCompanyResolver.ts",
    "src/components/atomic-crm/dataImport/useImportableResources.ts",
    "src/components/atomic-crm/types.ts",
    "src/components/atomic-crm/consts.ts",
    "src/components/atomic-crm/activity/ActivityLogCompanyCreated.tsx",
    "src/components/atomic-crm/activity/ActivityLog.tsx",
    "src/components/atomic-crm/activity/ActivityLogContext.tsx",
    "src/components/atomic-crm/activity/ActivityLogIterator.tsx",
    "src/components/atomic-crm/activity/ActivityLogContactCreated.tsx",
    "src/components/atomic-crm/activity/ActivityLogContactNoteCreated.tsx",
    "src/components/atomic-crm/activity/ActivityLogDealCreated.tsx",
    "src/components/atomic-crm/activity/ActivityLogDealNoteCreated.tsx",
    "src/components/atomic-crm/providers/commons/activity.ts",
    "src/components/atomic-crm/root/defaultConfiguration.ts",
    "src/components/atomic-crm/root/ConfigurationContext.tsx",
    "src/App.tsx",
    "src/components/atomic-crm/contacts/ContactInputs.tsx",
    "src/components/atomic-crm/contacts/ContactListContent.tsx",
    "src/components/atomic-crm/contacts/ContactList.tsx",
    "src/components/atomic-crm/contacts/contactModel.ts",
    "src/components/atomic-crm/contacts/ExportVCardButton.tsx",
    "src/components/atomic-crm/contacts/useContactImport.tsx",
    "src/components/atomic-crm/contacts/Avatar.tsx",
    "src/components/atomic-crm/contacts/contacts_export.csv",
    "src/components/atomic-crm/deals/DealInputs.tsx",
    "src/components/atomic-crm/deals/DealCard.tsx",
    "src/components/atomic-crm/deals/DealShow.tsx",
    "src/components/atomic-crm/deals/DealEdit.tsx",
    "src/components/atomic-crm/deals/DealList.tsx",
    "src/components/atomic-crm/deals/ContactList.tsx",
    "src/components/atomic-crm/notes/Note.tsx",
    "src/components/atomic-crm/misc/ContactOption.tsx",
    "src/components/atomic-crm/misc/useImportFromJson.ts",
    "src/components/atomic-crm/misc/ImportPage.tsx",
    "src/components/atomic-crm/misc/import-sample.json",
    "src/components/atomic-crm/providers/fakerest/dataProvider.ts",
    "src/components/atomic-crm/providers/commons/mergeContacts.ts",
    "src/components/atomic-crm/providers/fakerest/dataGenerator/companies.ts",
    "src/components/atomic-crm/providers/fakerest/dataGenerator/index.ts",
    "src/components/atomic-crm/providers/fakerest/dataGenerator/types.ts",
    "src/components/atomic-crm/providers/fakerest/dataGenerator/contacts.ts",
    "src/components/atomic-crm/providers/fakerest/dataGenerator/deals.ts",
    "src/components/atomic-crm/providers/commons/englishCrmMessages.ts",
    "src/components/atomic-crm/providers/commons/frenchCrmMessages.ts",
    "src/test/StoryWrapper.tsx",
    "test-data/contacts.csv",
    "server/src/records/entities.ts",
    "server/src/records/routes.ts",
    "server/src/records/service.ts",
    "server/src/records/search.ts",
    "server/src/records/fkScope.ts",
    "server/src/records/views-routes.ts",
    "server/src/search/ftsDocs.ts",
    "server/src/approvals/sensitive.ts",
    "server/src/mcp/business.ts",
    "server/src/mcp/descriptions.ts",
    "server/src/mcp/server.ts",
    "server/migrations/0001_core.sql",
    "server/migrations/0004_views.sql",
    "server/test/records-api.test.ts",
    "server/test/authz-matrix.test.ts",
    "server/test/records-fk-scope.test.ts",
    "server/test/views-search.test.ts",
    "src/components/atomic-crm/layout/navModel.ts",
    "src/components/atomic-crm/layout/Sidebar.tsx",
    "src/components/atomic-crm/layout/MobileTabBar.tsx",
    "src/components/atomic-crm/layout/paletteDestinations.ts",
    "src/components/atomic-crm/providers/http/dataProvider.ts",
    "src/components/atomic-crm/providers/http/filters.ts",
    "src/components/atomic-crm/providers/commons/messages/companies.en.ts",
    "src/components/atomic-crm/providers/commons/messages/companies.fr.ts",
    "server/src/hub/companyHub.ts",
    "server/src/hub/companyHubRoute.ts",
    "server/test/company-hub.test.ts",
    "src/components/atomic-crm/contacts/MobileCompanyLink.tsx",
  ],
  contacts: [
    "src/components/atomic-crm/dataImport/useImportableResources.ts",
    "src/components/atomic-crm/dataImport/useCompanyResolver.ts",
    "src/components/atomic-crm/types.ts",
    "src/components/atomic-crm/consts.ts",
    "src/components/atomic-crm/activity/ActivityLogContactCreated.tsx",
    "src/components/atomic-crm/activity/ActivityLogContactNoteCreated.tsx",
    "src/components/atomic-crm/activity/ActivityLogIterator.tsx",
    "src/components/atomic-crm/activity/ActivityLog.tsx",
    "src/components/atomic-crm/activity/ActivityLogContext.tsx",
    "src/components/atomic-crm/providers/commons/activity.ts",
    "src/components/atomic-crm/dashboard/Dashboard.tsx",
    "src/components/atomic-crm/dashboard/MobileDashboard.tsx",
    "src/components/atomic-crm/companies/CompanyShow.tsx",
    "src/components/atomic-crm/companies/CompanyList.tsx",
    "src/components/atomic-crm/notes/foreignKeyMapping.ts",
    "src/components/atomic-crm/notes/NoteInputs.tsx",
    "src/components/atomic-crm/notes/NoteInputs.test.tsx",
    "src/components/atomic-crm/notes/NoteCreate.tsx",
    "src/components/atomic-crm/notes/NotesIterator.tsx",
    "src/components/atomic-crm/notes/Note.tsx",
    "src/components/atomic-crm/notes/NoteAttachments.tsx",
    "src/components/atomic-crm/notes/index.ts",
    "src/components/atomic-crm/notes/NoteCreateSheet.tsx",
    "src/components/atomic-crm/notes/NoteEditSheet.tsx",
    "src/components/atomic-crm/notes/NoteShowPage.tsx",
    "src/components/atomic-crm/notes/NotesIteratorMobile.tsx",
    "src/components/atomic-crm/notes/NoteInputsMobile.tsx",
    "src/components/atomic-crm/tasks/AddTask.tsx",
    "src/components/atomic-crm/tasks/Task.tsx",
    "src/components/atomic-crm/tasks/TaskCreateSheet.tsx",
    "src/components/atomic-crm/tasks/TaskCreateSheet.stories.tsx",
    "src/components/atomic-crm/tasks/TaskCreateSheet.test.tsx",
    "src/components/atomic-crm/tasks/TaskEditSheet.tsx",
    "src/components/atomic-crm/tasks/TaskFormContent.tsx",
    "src/components/atomic-crm/tasks/TasksIterator.tsx",
    "src/components/atomic-crm/tasks/TasksListFilter.tsx",
    "src/components/atomic-crm/tasks/TasksListFilter.test.tsx",
    "src/components/atomic-crm/tasks/TasksListByDueDate.tsx",
    "src/components/atomic-crm/deals/DealInputs.tsx",
    "src/components/atomic-crm/deals/DealShow.tsx",
    "src/components/atomic-crm/deals/ContactList.tsx",
    "src/components/atomic-crm/deals/DealEmpty.tsx",
    "src/components/atomic-crm/misc/ContactOption.tsx",
    "src/components/atomic-crm/misc/useImportFromJson.ts",
    "src/components/atomic-crm/misc/ImportPage.tsx",
    "src/components/atomic-crm/misc/import-sample.json",
    "src/components/atomic-crm/providers/commons/mergeContacts.ts",
    "src/components/atomic-crm/providers/fakerest/dataProvider.ts",
    "src/components/atomic-crm/providers/fakerest/dataGenerator/contacts.ts",
    "src/components/atomic-crm/providers/fakerest/dataGenerator/contactNotes.ts",
    "src/components/atomic-crm/providers/fakerest/dataGenerator/finalize.ts",
    "src/components/atomic-crm/providers/fakerest/dataGenerator/index.ts",
    "src/components/atomic-crm/providers/fakerest/dataGenerator/types.ts",
    "src/components/atomic-crm/providers/fakerest/dataGenerator/deals.ts",
    "src/components/atomic-crm/providers/fakerest/dataGenerator/tasks.ts",
    "src/components/atomic-crm/providers/fakerest/dataGenerator/companies.ts",
    "src/components/atomic-crm/providers/commons/englishCrmMessages.ts",
    "src/components/atomic-crm/providers/commons/frenchCrmMessages.ts",
    "src/test/StoryWrapper.tsx",
    "server/src/records/entities.ts",
    "server/src/records/routes.ts",
    "server/src/records/service.ts",
    "server/src/records/search.ts",
    "server/src/records/fkScope.ts",
    "server/src/records/views-routes.ts",
    "server/src/search/ftsDocs.ts",
    "server/src/approvals/sensitive.ts",
    "server/src/mcp/business.ts",
    "server/src/mcp/descriptions.ts",
    "server/src/mcp/server.ts",
    "server/migrations/0001_core.sql",
    "server/migrations/0004_views.sql",
    "server/test/records-api.test.ts",
    "server/test/authz-matrix.test.ts",
    "server/test/records-fk-scope.test.ts",
    "server/test/views-search.test.ts",
    "src/components/atomic-crm/layout/navModel.ts",
    "src/components/atomic-crm/layout/Sidebar.tsx",
    "src/components/atomic-crm/layout/MobileTabBar.tsx",
    "src/components/atomic-crm/layout/paletteDestinations.ts",
    "src/components/atomic-crm/providers/http/dataProvider.ts",
    "src/components/atomic-crm/providers/http/filters.ts",
    "src/components/atomic-crm/dashboard/Cockpit.tsx",
    "src/components/atomic-crm/dashboard/useHomeCounts.ts",
    "src/components/atomic-crm/providers/commons/messages/crm-contacts.en.ts",
    "src/components/atomic-crm/providers/commons/messages/crm-contacts.fr.ts",
    "src/components/atomic-crm/providers/commons/messages/addressbook.en.ts",
    "src/components/atomic-crm/providers/commons/messages/addressbook.fr.ts",
    "server/src/contacts/merge.ts",
    "server/src/contacts/mergeRoutes.ts",
    "server/src/contacts/references.ts",
    "server/src/contacts/writeThrough.ts",
    "server/src/contacts/fields.ts",
    "server/test/contacts-merge.test.ts",
    "server/test/contacts-write.test.ts",
    "src/components/atomic-crm/deals/DealContactsInput.tsx",
  ],
  deals: [
    "src/components/atomic-crm/dataImport/useDealImport.ts",
    "src/components/atomic-crm/dataImport/deals_sample.csv",
    "src/components/atomic-crm/dataImport/useImportableResources.ts",
    "src/components/atomic-crm/types.ts",
    "src/components/atomic-crm/consts.ts",
    "src/components/atomic-crm/activity/ActivityLogDealCreated.tsx",
    "src/components/atomic-crm/activity/ActivityLogDealNoteCreated.tsx",
    "src/components/atomic-crm/providers/fakerest/dataGenerator/deals.ts",
    "src/components/atomic-crm/providers/fakerest/dataGenerator/dealNotes.ts",
    "src/components/atomic-crm/notes/foreignKeyMapping.ts",
    "src/components/atomic-crm/notes/NoteInputs.tsx",
    "src/components/atomic-crm/notes/NoteCreate.tsx",
    "src/components/atomic-crm/notes/Note.tsx",
    "src/components/atomic-crm/notes/NoteAttachments.tsx",
    "src/components/atomic-crm/notes/NotesIterator.tsx",
    "src/components/atomic-crm/notes/NoteInputs.test.tsx",
    "src/components/atomic-crm/activity/ActivityLogIterator.tsx",
    "src/components/atomic-crm/activity/ActivityLog.tsx",
    "src/components/atomic-crm/activity/ActivityLogContext.tsx",
    "src/components/atomic-crm/dashboard/Dashboard.tsx",
    "src/components/atomic-crm/providers/commons/activity.ts",
    "src/components/atomic-crm/providers/commons/mergeContacts.ts",
    "src/components/atomic-crm/providers/fakerest/dataProvider.ts",
    "src/components/atomic-crm/providers/fakerest/dataGenerator/index.ts",
    "src/components/atomic-crm/providers/fakerest/dataGenerator/types.ts",
    "src/components/atomic-crm/providers/fakerest/dataGenerator/companies.ts",
    "src/components/atomic-crm/providers/commons/englishCrmMessages.ts",
    "src/components/atomic-crm/providers/commons/frenchCrmMessages.ts",
    "src/components/atomic-crm/providers/commons/i18nProvider.test.ts",
    "src/components/atomic-crm/root/defaultConfiguration.ts",
    "src/components/atomic-crm/root/ConfigurationContext.tsx",
    "src/App.tsx",
    "src/components/atomic-crm/companies/CompanyShow.tsx",
    "src/components/atomic-crm/contacts/ContactMergeButton.tsx",
    "src/test/StoryWrapper.tsx",
    "server/src/records/entities.ts",
    "server/src/records/routes.ts",
    "server/src/records/service.ts",
    "server/src/records/search.ts",
    "server/src/records/fkScope.ts",
    "server/src/records/views-routes.ts",
    "server/src/search/ftsDocs.ts",
    "server/src/approvals/sensitive.ts",
    "server/src/mcp/business.ts",
    "server/src/mcp/descriptions.ts",
    "server/src/mcp/server.ts",
    "server/migrations/0001_core.sql",
    "server/migrations/0004_views.sql",
    "server/test/records-api.test.ts",
    "server/test/authz-matrix.test.ts",
    "server/test/records-fk-scope.test.ts",
    "server/test/views-search.test.ts",
    "src/components/atomic-crm/layout/navModel.ts",
    "src/components/atomic-crm/layout/Sidebar.tsx",
    "src/components/atomic-crm/layout/MobileTabBar.tsx",
    "src/components/atomic-crm/layout/paletteDestinations.ts",
    "src/components/atomic-crm/providers/http/dataProvider.ts",
    "src/components/atomic-crm/providers/http/filters.ts",
    "src/components/atomic-crm/dashboard/Cockpit.tsx",
    "src/components/atomic-crm/dashboard/useHomeCounts.ts",
    "src/components/atomic-crm/providers/commons/messages/deals.en.ts",
    "src/components/atomic-crm/providers/commons/messages/deals.fr.ts",
    "src/components/atomic-crm/dashboard/CockpitDeals.tsx",
    "src/components/atomic-crm/dashboard/useDealsToAct.ts",
    "server/src/reports/forecast.ts",
    "server/src/reports/routes.ts",
  ],
  tags: [
    "src/components/atomic-crm/types.ts",
    "src/components/atomic-crm/contacts/TagsList.tsx",
    "src/components/atomic-crm/contacts/TagsListEdit.tsx",
    "src/components/atomic-crm/contacts/BulkTagButton.tsx",
    "src/components/atomic-crm/contacts/ContactAside.tsx",
    "src/components/atomic-crm/contacts/ContactListContent.tsx",
    "src/components/atomic-crm/contacts/ContactList.tsx",
    "src/components/atomic-crm/contacts/ContactListFilter.tsx",
    "src/components/atomic-crm/contacts/contactModel.ts",
    "src/components/atomic-crm/contacts/useContactImport.tsx",
    "src/components/atomic-crm/companies/CompanyShow.tsx",
    "src/components/atomic-crm/misc/useImportFromJson.ts",
    "src/components/atomic-crm/providers/commons/mergeContacts.ts",
    "src/components/atomic-crm/providers/commons/englishCrmMessages.ts",
    "src/components/atomic-crm/providers/commons/frenchCrmMessages.ts",
    "src/components/atomic-crm/providers/fakerest/dataGenerator/contacts.ts",
    "src/components/atomic-crm/providers/fakerest/dataGenerator/index.ts",
    "src/components/atomic-crm/providers/fakerest/dataGenerator/types.ts",
    "src/components/atomic-crm/contacts/ContactList.stories.tsx",
    "src/components/atomic-crm/contacts/ContactList.test.tsx",
    "src/test/StoryWrapper.tsx",
    "src/components/atomic-crm/contacts/contacts_export.csv",
    "test-data/contacts.csv",
    "server/src/records/entities.ts",
    "server/src/records/routes.ts",
    "server/src/records/service.ts",
    "server/src/records/search.ts",
    "server/src/records/fkScope.ts",
    "server/src/records/views-routes.ts",
    "server/src/search/ftsDocs.ts",
    "server/src/approvals/sensitive.ts",
    "server/src/mcp/business.ts",
    "server/src/mcp/descriptions.ts",
    "server/src/mcp/server.ts",
    "server/migrations/0001_core.sql",
    "server/migrations/0004_views.sql",
    "server/test/records-api.test.ts",
    "server/test/authz-matrix.test.ts",
    "server/test/records-fk-scope.test.ts",
    "server/test/views-search.test.ts",
    "src/components/atomic-crm/providers/http/dataProvider.ts",
    "src/components/atomic-crm/providers/http/filters.ts",
    "src/components/atomic-crm/providers/commons/messages/crm-contacts.en.ts",
    "src/components/atomic-crm/providers/commons/messages/crm-contacts.fr.ts",
    "src/components/atomic-crm/providers/fakerest/dataGenerator/tags.ts",
    "src/components/atomic-crm/contacts/TagBadgeContrast.test.tsx",
    "src/components/atomic-crm/contacts/TagsListEdit.test.tsx",
    "server/src/contacts/merge.ts",
    "server/test/contacts-tags-filter.test.ts",
  ],
  tasks: [
    "src/components/atomic-crm/types.ts",
    "src/components/atomic-crm/contacts/ContactTasksList.tsx",
    "src/components/atomic-crm/providers/fakerest/dataGenerator/tasks.ts",
    "src/components/atomic-crm/dashboard/Dashboard.tsx",
    "src/components/atomic-crm/contacts/ContactAside.tsx",
    "src/components/atomic-crm/contacts/ContactListContent.tsx",
    "src/components/atomic-crm/contacts/ContactListFilter.tsx",
    "src/components/atomic-crm/contacts/ContactMergeButton.tsx",
    "src/components/atomic-crm/companies/CompanyShow.tsx",
    "src/components/atomic-crm/misc/useImportFromJson.ts",
    "src/components/atomic-crm/misc/ImportPage.tsx",
    "src/components/atomic-crm/misc/import-sample.json",
    "src/components/atomic-crm/providers/commons/mergeContacts.ts",
    "src/components/atomic-crm/providers/fakerest/dataProvider.ts",
    "src/components/atomic-crm/providers/fakerest/dataGenerator/index.ts",
    "src/components/atomic-crm/providers/fakerest/dataGenerator/types.ts",
    "src/components/atomic-crm/providers/fakerest/dataGenerator/contacts.ts",
    "src/test/StoryWrapper.tsx",
    "src/components/atomic-crm/providers/commons/englishCrmMessages.ts",
    "src/components/atomic-crm/providers/commons/frenchCrmMessages.ts",
    "src/components/atomic-crm/root/defaultConfiguration.ts",
    "src/components/atomic-crm/root/ConfigurationContext.tsx",
    "src/App.tsx",
    "server/src/records/entities.ts",
    "server/src/records/routes.ts",
    "server/src/records/service.ts",
    "server/src/records/search.ts",
    "server/src/records/fkScope.ts",
    "server/src/records/views-routes.ts",
    "server/src/search/ftsDocs.ts",
    "server/src/approvals/sensitive.ts",
    "server/src/mcp/business.ts",
    "server/src/mcp/descriptions.ts",
    "server/src/mcp/server.ts",
    "server/migrations/0001_core.sql",
    "server/migrations/0004_views.sql",
    "server/test/records-api.test.ts",
    "server/test/authz-matrix.test.ts",
    "server/test/records-fk-scope.test.ts",
    "server/test/views-search.test.ts",
    "src/components/atomic-crm/layout/navModel.ts",
    "src/components/atomic-crm/layout/Sidebar.tsx",
    "src/components/atomic-crm/layout/MobileTabBar.tsx",
    "src/components/atomic-crm/layout/paletteDestinations.ts",
    "src/components/atomic-crm/providers/http/dataProvider.ts",
    "src/components/atomic-crm/providers/http/filters.ts",
    "src/components/atomic-crm/dashboard/Cockpit.tsx",
    "src/components/atomic-crm/dashboard/useHomeCounts.ts",
    "src/components/atomic-crm/providers/commons/messages/tasks.en.ts",
    "src/components/atomic-crm/providers/commons/messages/tasks.fr.ts",
    "src/components/atomic-crm/dashboard/CockpitTaskRow.tsx",
    "src/components/atomic-crm/dashboard/cockpitTasks.ts",
    "server/src/push/triggers/tasks.ts",
    "server/test/task-owner.test.ts",
  ],
} as const;
const sharedDependentFiles: string[] = [
  "src/components/atomic-crm/root/CRM.tsx",
];
const resourceFilesPath = "src/components/atomic-crm" as const;

// ================================   TYPES   ================================
type InitialResource = (typeof initialResource)[number];
type DependentFile = string;
type ResourceFiles = Record<InitialResource, DependentFile[]>;

// ================================ FUNCTIONS ================================
const main = async () => {
  const resourcesToDelete = getResources();
  const basePath = process.cwd();
  for (const resource of resourcesToDelete) {
    await deleteIsolatedFiles(resource, basePath);
  }
  returnDependentFiles(resourcesToDelete);
};

// Get the resources to delete from the command line arguments (one or more),
// validate each one, and de-duplicate.
const getResources = (): InitialResource[] => {
  const args = process.argv.slice(2);
  if (args.length === 0) {
    console.error(
      "Please provide at least one resource to delete (you may pass several).",
    );
    process.exit(1);
  }

  const invalid = args.filter(
    (resource) => !initialResource.includes(resource as InitialResource),
  );
  if (invalid.length > 0) {
    console.error(
      `Resource(s) ${invalid
        .map((resource) => `"${resource}"`)
        .join(", ")} do not exist. Valid resources: ${initialResource.join(
        ", ",
      )}.`,
    );
    process.exit(1);
  }

  return [...new Set(args)] as InitialResource[];
};

// Delete the resource folder and its files.
const deleteIsolatedFiles = async (
  resource: InitialResource,
  basePath: string,
) => {
  const folderPath = `${basePath}/${resourceFilesPath}/${resource}`;

  if (!existsSync(folderPath)) {
    console.error(
      `Folder for resource "${resource}" does not exist. Skipping deletion of isolated files.`,
    );
    process.exit(1);
  }

  await rm(folderPath, { recursive: true, force: true });
};

// Return to Claude all the files dependent on the deleted resource(s).
// When several resources are deleted at once, merge and de-duplicate their
// dependent-file lists, then drop any file that lives inside a folder we just
// deleted (e.g. `companies/CompanyShow.tsx` is a dependent of `contacts`, but
// it is gone once `companies` is deleted too).
const returnDependentFiles = (resources: InitialResource[]) => {
  const deletedFolders = resources.map(
    (resource) => `${resourceFilesPath}/${resource}/`,
  );

  const merged = new Set<DependentFile>([
    ...resources.flatMap((resource) => dependentFiles[resource]),
    ...sharedDependentFiles,
  ]);

  const allDependentFilesToReturn = [...merged]
    .filter((file) => !deletedFolders.some((folder) => file.startsWith(folder)))
    .sort();

  // eslint-disable-next-line no-console
  console.log(
    `Dependent files for resource(s) ${resources
      .map((resource) => `"${resource}"`)
      .join(", ")}:\n`,
    allDependentFilesToReturn,
  );
  process.exit(0);
};

// ================================  MAIN CALL  ================================
await main();
