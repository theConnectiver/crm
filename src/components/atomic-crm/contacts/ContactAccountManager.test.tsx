import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { ResourceContextProvider } from "ra-core";

import { StoryWrapper } from "@/test/StoryWrapper";
import { createHttpDataProvider } from "../providers/http/dataProvider";
import { ContactCreate } from "./ContactCreate";
import { ContactList } from "./ContactList";

// The real HTTP data provider over a stubbed API: the account manager is the
// contact's owner, a user id (never the session e-mail, never the legacy sales_id).

const users = [
  { id: 1, email: "alice@example.test", role: "super-admin" },
  { id: 2, email: "bob@example.test", role: "user" },
];
const contacts = [
  { id: 10, first_name: "Ada", last_name: "Lovelace", owner_id: 1, tags: [] },
  { id: 11, first_name: "Grace", last_name: "Hopper", owner_id: 2, tags: [] },
];

const authProvider = {
  getIdentity: async () => ({
    id: "alice@example.test",
    fullName: "alice@example.test",
  }),
};

const apiRequests: string[] = [];
const apiBodies: Record<string, unknown>[] = [];

const respond = (rows: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(rows), {
    status: 200,
    headers: { "content-type": "application/json" },
    ...init,
  });

const fetchStub = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(String(input), "http://localhost");
  apiRequests.push(`${init?.method ?? "GET"} ${url.pathname}${url.search}`);
  if (init?.method === "POST") {
    const body = JSON.parse(String(init.body));
    apiBodies.push(body);
    return respond({ id: 99, ...body });
  }
  if (url.pathname === "/api/users") return respond(users);
  if (url.pathname === "/api/contacts_summary") {
    const owner = url.searchParams.get("owner_id");
    return respond(
      contacts.filter((c) => owner === null || String(c.owner_id) === owner),
    );
  }
  return respond([]);
}) as typeof fetch;

const dataProvider = createHttpDataProvider({ fetchImpl: fetchStub });

beforeEach(() => {
  apiRequests.length = 0;
  apiBodies.length = 0;
  page.viewport(1600, 900);
});

describe("account manager, over the HTTP data provider", () => {
  it("lists the users by name in the picker and defaults a new contact to the signed-in user", async () => {
    const screen = await render(
      <StoryWrapper
        initialEntries={["/contacts/create"]}
        authProvider={authProvider}
        dataProvider={dataProvider}
        silent
      >
        <ContactCreate />
      </StoryWrapper>,
    );

    const picker = screen.getByRole("combobox", { name: "Account manager" });
    await expect.element(picker).toBeVisible();
    await expect.element(picker).toHaveTextContent("Alice");
    await expect.element(picker).not.toHaveTextContent("@");

    await picker.click();
    await expect
      .element(screen.getByRole("option", { name: "Bob" }))
      .toBeVisible();
    await expect
      .element(screen.getByRole("option", { name: "Alice" }))
      .toBeVisible();
    await screen.getByRole("option", { name: "Bob" }).click();

    await screen.getByLabelText(/first name/i).fill("Ada");
    await screen.getByLabelText(/last name/i).fill("Lovelace");
    await screen.getByRole("button", { name: /^save$/i }).click();

    await expect
      .poll(() => apiBodies.find((body) => body.first_name === "Ada"))
      .toMatchObject({ owner_id: 2 });
    expect(apiBodies.every((body) => !("sales_id" in body))).toBe(true);
  });

  it("filters the list by account manager with a user id, and never sends the e-mail as an id", async () => {
    const screen = await render(
      <StoryWrapper
        authProvider={authProvider}
        dataProvider={dataProvider}
        silent
      >
        <ResourceContextProvider value="contacts">
          <ContactList />
        </ResourceContextProvider>
      </StoryWrapper>,
    );

    await expect.element(screen.getByText("Grace Hopper")).toBeVisible();
    await screen
      .getByRole("button", { name: "bob@example.test" })
      .first()
      .click();

    await expect
      .element(screen.getByText("Ada Lovelace"))
      .not.toBeInTheDocument();
    await expect.element(screen.getByText("Grace Hopper")).toBeVisible();
    expect(apiRequests.some((r) => r.includes("owner_id=2"))).toBe(true);
    // The legacy `sales_id` (a foreign key to a table with no rows) is never used.
    expect(apiRequests.some((r) => r.includes("sales_id"))).toBe(false);
  });
});
