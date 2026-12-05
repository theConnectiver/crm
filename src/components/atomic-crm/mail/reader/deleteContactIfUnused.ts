import type { DataProvider } from "ra-core";

/**
 * Removes a contact a mail action created, unless something else now hangs on
 * it (a task or a note made later from the same sender): deleting it would
 * cascade to those rows.
 */
export const deleteContactIfUnused = async (
  dataProvider: DataProvider,
  contactId: number,
) => {
  for (const resource of ["tasks", "contact_notes"]) {
    const { total } = await dataProvider.getList(resource, {
      pagination: { page: 1, perPage: 1 },
      sort: { field: "id", order: "ASC" },
      filter: { contact_id: contactId },
    });
    if ((total ?? 0) > 0) return;
  }
  await dataProvider.delete("contacts", { id: contactId });
};
