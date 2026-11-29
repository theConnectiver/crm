import { afterEach, describe, expect, it } from "vitest";
import { createEgressFetch } from "../src/net/egress.ts";
import { JmapClient } from "../src/stalwart/client.ts";
import {
  JmapConflictError,
  JmapUncertainWriteError,
} from "../src/stalwart/errors.ts";
import { newContactCard } from "../src/stalwart/mapping.ts";
import { updateContact } from "../src/stalwart/update.ts";
import {
  startFakeJmapServer,
  type FakeJmapServer,
} from "./fixtures/jmap-server.ts";

let server: FakeJmapServer | undefined;
afterEach(async () => {
  await server?.close();
  server = undefined;
});

async function setup() {
  server = await startFakeJmapServer();
  const client = new JmapClient({
    baseUrl: server.origin,
    token: server.token,
    fetchImpl: createEgressFetch({ allowedHosts: [server.host] }),
    sleep: async () => {},
    random: () => 1,
  });
  const id = server.seed({
    "@type": "Card",
    version: "1.0",
    titles: { t1: { "@type": "Title", name: "Analyst", kind: "title" } },
    emails: {
      e1: { "@type": "EmailAddress", address: "a@x.example", pref: 1 },
      e2: { "@type": "EmailAddress", address: "b@x.example", label: "kept" },
    },
    phones: {
      p1: { "@type": "Phone", number: "+33 1", contexts: { work: true } },
    },
  });
  return { server, client, id };
}

const emailsOf = (s: FakeJmapServer, id: string) =>
  Object.values(
    (s.card(id)?.emails ?? {}) as Record<string, { address: string }>,
  )
    .map((e) => e.address)
    .sort();

describe("updateContact", () => {
  it("a title-only write leaves e-mails and phones untouched", async () => {
    const { server, client, id } = await setup();
    const before = structuredClone(server.card(id));
    await updateContact(client, id, { title: "Countess" });
    const after = server.card(id) as Record<string, any>;
    expect(after.titles.t1.name).toBe("Countess");
    expect(after.emails).toEqual((before as any).emails);
    expect(after.phones).toEqual((before as any).phones);
  });

  it("adding one e-mail keeps the existing ones and sends only that path", async () => {
    const { server, client, id } = await setup();
    await updateContact(client, id, {
      email_jsonb: [
        { email: "a@x.example", type: "Other" },
        { email: "b@x.example", type: "Other" },
        { email: "c@x.example", type: "Work" },
      ],
    });
    expect(emailsOf(server, id)).toEqual([
      "a@x.example",
      "b@x.example",
      "c@x.example",
    ]);
    const set = server.apiCalls("ContactCard/set").at(-1)!;
    const patch = (set.body as any).methodCalls[0][1].update[id];
    expect(Object.keys(patch)).toEqual(["emails/e3"]);
  });

  it("removing one e-mail removes only that entry", async () => {
    const { server, client, id } = await setup();
    await updateContact(client, id, {
      email_jsonb: [{ email: "a@x.example", type: "Other" }],
    });
    expect(emailsOf(server, id)).toEqual(["a@x.example"]);
    const set = server.apiCalls("ContactCard/set").at(-1)!;
    const patch = (set.body as any).methodCalls[0][1].update[id];
    expect(patch).toEqual({ "emails/e2": null });
  });

  it("does not lose an e-mail added on Stalwart between the read and the write", async () => {
    const { server, client, id } = await setup();
    // Another client adds e3 right after our read, once.
    let injected = false;
    const realGet = client.getContacts.bind(client);
    client.getContacts = async (...args) => {
      const result = await realGet(...args);
      if (!injected) {
        injected = true;
        const other = new JmapClient({
          baseUrl: server.origin,
          token: server.token,
          fetchImpl: createEgressFetch({ allowedHosts: [server.host] }),
        });
        await other.setContacts({
          update: {
            [id]: {
              "emails/e3": {
                "@type": "EmailAddress",
                address: "late@x.example",
              },
            },
          },
        });
      }
      return result;
    };
    await updateContact(client, id, {
      email_jsonb: [
        { email: "a@x.example", type: "Other" },
        { email: "b@x.example", type: "Other" },
        { email: "mine@x.example", type: "Work" },
      ],
    });
    expect(emailsOf(server, id)).toContain("late@x.example");
    expect(emailsOf(server, id)).toContain("mine@x.example");
  });

  it("gives a clear error when the card keeps changing", async () => {
    const { server, client, id } = await setup();
    const realGet = client.getContacts.bind(client);
    client.getContacts = async (...args) => {
      const result = await realGet(...args);
      server.seed({ "@type": "Card" }); // moves the state after every read
      return result;
    };
    await expect(
      updateContact(client, id, { title: "X" }),
    ).rejects.toBeInstanceOf(JmapConflictError);
  });
});

describe("create after a 5xx", () => {
  it("is not retried and reports that the card may exist", async () => {
    const { server, client } = await setup();
    await client.getSession();
    const before = server.apiCalls("ContactCard/set").length;
    server.failNext({ status: 503 });
    const error = await client
      .setContacts({
        create: { n1: newContactCard({ first_name: "Grace" }, "ab1") },
      })
      .catch((e) => e);
    expect(error).toBeInstanceOf(JmapUncertainWriteError);
    expect(error.message).toMatch(/may already exist/);
    expect(server.apiCalls("ContactCard/set").length).toBe(before + 1);
    expect(server.requests.filter((r) => r.url === "/jmap/api")).toHaveLength(
      1,
    );
  });
});
