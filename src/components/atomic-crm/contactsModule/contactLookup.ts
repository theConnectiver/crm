import type { DataProvider } from "ra-core";

const sameEmail = (a: string) => (b: string) =>
  a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Whether a contact already holds this address. Asks the server for the exact
 * address (`email_fts` is the JSON array of a card's addresses, so the quoted
 * address only matches a whole entry), then confirms on the returned cards
 * because `_` and `%` are wildcards in the filter.
 */
export const contactExistsForEmail = async (
  dataProvider: Pick<DataProvider, "getList">,
  email: string,
): Promise<boolean> => {
  const { data } = await dataProvider.getList<{
    id: number;
    email_jsonb?: { email: string }[];
  }>("contacts", {
    pagination: { page: 1, perPage: 10 },
    sort: { field: "id", order: "ASC" },
    filter: { "email_fts@ilike": `*"${email.trim().replaceAll('"', "")}"*` },
  });
  const matches = sameEmail(email);
  return data.some((c) => (c.email_jsonb ?? []).some((e) => matches(e.email)));
};
