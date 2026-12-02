import type { DataProvider } from "ra-core";

import { CONTACT_CREATED } from "../../consts";
import { getActivityLog } from "./activity";

const providerWith = (contacts: Record<string, unknown>[]) =>
  ({
    getList: async (resource: string) => ({
      data: resource === "contacts" ? contacts : [],
      total: 0,
    }),
  }) as unknown as DataProvider;

describe("getActivityLog", () => {
  it("lists a contact as created on its first_seen date", async () => {
    const log = await getActivityLog(
      providerWith([
        { id: 1, company_id: 7, sales_id: 1, first_seen: "2026-03-01" },
      ]),
    );

    expect(log).toMatchObject([
      { type: CONTACT_CREATED, date: "2026-03-01", company_id: 7 },
    ]);
  });

  it("leaves out an old contact with no first_seen instead of dating it 1 January 1970", async () => {
    const log = await getActivityLog(
      providerWith([
        { id: 1, company_id: 7, sales_id: 1, first_seen: null },
        { id: 2, company_id: 7, sales_id: 1, first_seen: "2026-03-01" },
      ]),
    );

    expect(log.map((activity) => activity.id)).toEqual(["contact.2.created"]);
  });
});
