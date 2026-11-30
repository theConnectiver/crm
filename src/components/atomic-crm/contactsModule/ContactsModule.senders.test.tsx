import { render } from "vitest-browser-react";
import { page } from "vitest/browser";

import { StoryWrapper, buildContact } from "@/test/StoryWrapper";
import type { Db } from "../providers/fakerest/dataGenerator/types";
import type { MailApi } from "../mail/mailbox-switch/mailApi";
import { splitSenderName } from "./contactName";
import { ContactsModule } from "./ContactsModule";

const data = {
  users: [],
  organizations: [],
  contacts: [
    {
      ...buildContact({
        id: 1,
        first_name: "Ada",
        last_name: "Lovelace",
        email_jsonb: [{ email: "ada@analytical.example", type: "Work" }],
      }),
      owner_id: null,
      owner_email: null,
      organization_id: null,
      organization_name: null,
      is_draft: 0,
    },
  ],
} as unknown as Partial<Db>;

const from = (name: string | null, email: string) => ({
  id: email,
  threadId: null,
  mailboxIds: { inbox: true },
  keywords: {},
  from: [{ name, email }],
  subject: "Hello",
  preview: "",
  receivedAt: null,
  size: 1,
  hasAttachment: false,
});

const mailApi = (): MailApi =>
  ({
    listAccounts: async () => [{ accountId: "acc", email: "me@example.test" }],
    listMailboxes: async () => [
      { id: "inbox", name: "Inbox", role: "inbox" },
      { id: "sent", name: "Sent", role: "sent" },
    ],
    listMessages: async () => ({
      total: 4,
      position: 0,
      items: [
        from("Ada Lovelace", "ADA@analytical.example"),
        from("Grace Brewster Hopper", "grace@navy.example"),
        from(null, "noreply@shop.example"),
        from("Grace again", "Grace@navy.example"),
      ],
    }),
  }) as unknown as MailApi;

const Module = ({
  api,
  dataProvider,
}: {
  api: MailApi;
  dataProvider?: Parameters<typeof StoryWrapper>[0]["dataProvider"];
}) => (
  <StoryWrapper
    data={data}
    dataProvider={dataProvider}
    authProvider={{
      getIdentity: async () => ({ id: "me@example.test", fullName: "Me" }),
    }}
  >
    <ContactsModule mailApi={api} />
  </StoryWrapper>
);

describe("Contacts module, senders without a card", () => {
  it("lists each Inbox sender that has no card once, and counts them", async () => {
    const screen = await render(<Module api={mailApi()} />);

    await page.getByRole("tab", { name: /Senders without a card/ }).click();

    const list = screen.getByRole("list", { name: "Senders without a card" });
    await expect.element(list).toBeVisible();
    await expect.element(list.getByText("grace@navy.example")).toBeVisible();
    await expect.element(list.getByText("noreply@shop.example")).toBeVisible();
    await expect
      .element(list.getByText("ada@analytical.example"))
      .not.toBeInTheDocument();
    await expect
      .element(screen.getByRole("tab", { name: /Senders without a card 2/ }))
      .toBeVisible();
  });

  it("creates the card from a sender and removes the sender from the list", async () => {
    const create = vi.fn().mockResolvedValue({ data: { id: 99 } });
    const screen = await render(
      <Module api={mailApi()} dataProvider={{ create }} />,
    );
    await page.getByRole("tab", { name: /Senders without a card/ }).click();

    await page
      .getByRole("button", { name: "Add Grace Brewster Hopper" })
      .click();

    await expect.poll(() => create.mock.calls.length).toBe(1);
    expect(create.mock.calls[0]![0]).toBe("contacts");
    expect(create.mock.calls[0]![1].data).toMatchObject({
      first_name: "Grace Brewster",
      last_name: "Hopper",
      email_jsonb: [{ email: "grace@navy.example", type: "Work" }],
    });
    await expect.element(screen.getByText("Contact added")).toBeVisible();
  });

  it("does not draw the tab when the mailbox cannot be read", async () => {
    const api = {
      ...mailApi(),
      listAccounts: async () => {
        throw new Error("down");
      },
    } as unknown as MailApi;
    const screen = await render(<Module api={api} />);

    await expect.element(screen.getByText("Ada Lovelace")).toBeVisible();
    await expect
      .element(screen.getByRole("tab", { name: /Senders without a card/ }))
      .not.toBeInTheDocument();
  });

  it("says so when every sender already has a card", async () => {
    const api = {
      ...mailApi(),
      listMessages: async () => ({
        total: 1,
        position: 0,
        items: [from("Ada", "ada@analytical.example")],
      }),
    } as unknown as MailApi;
    const screen = await render(<Module api={api} />);
    await page.getByRole("tab", { name: /Senders without a card/ }).click();

    await expect
      .element(screen.getByText("Every sender has a card."))
      .toBeVisible();
  });
});

describe("splitSenderName", () => {
  it("puts the last word in the last name and falls back to the address", () => {
    expect(splitSenderName({ name: "Jane van Doe", email: "j@x.org" })).toEqual(
      { first_name: "Jane van", last_name: "Doe" },
    );
    expect(
      splitSenderName({ name: null, email: "noreply@shop.example" }),
    ).toEqual({ first_name: "", last_name: "noreply" });
  });
});

describe("Contacts module, link with the CRM record", () => {
  it("saves a card to the resource and id that the CRM record link opens", async () => {
    const update = vi.fn().mockResolvedValue({ data: { id: 1 } });
    const screen = await render(
      <Module api={mailApi()} dataProvider={{ update }} />,
    );
    await page.getByRole("button", { name: /Ada Lovelace/ }).click();
    await page.getByRole("textbox", { name: "First name" }).fill("Augusta");
    await page.getByRole("button", { name: "Save" }).click();

    await expect.poll(() => update.mock.calls.length).toBe(1);
    expect(update.mock.calls[0]![0]).toBe("contacts");
    expect(update.mock.calls[0]![1].id).toBe(1);
    await expect
      .element(screen.getByRole("link", { name: "Open the CRM record" }))
      .toHaveAttribute("href", "/contacts/1/show");
  });
});
