import http from "node:http";
import type { AddressInfo } from "node:net";

// In-memory fake of the Stalwart JMAP Mail endpoints the CRM reads and writes
// with the administration key and a target `accountId` (V1 B(a)):
// `GET /jmap/session`, `POST /jmap` with Mailbox/get, Email/query|get|set, and
// `GET /jmap/download/<account>/<blob>/<name>`. It never talks to a real server.

type Json = Record<string, unknown>;
type Mailbox = Json & { id: string };
type Email = Json & { id: string; mailboxIds: Record<string, boolean> };

export type MailAccountSeed = {
  mailboxes: Mailbox[];
  emails: Email[];
  blobs?: Record<
    string,
    {
      type: string;
      body: string;
      /** Binary content (base64); wins over `body`. */
      base64?: string;
      status?: number;
    }
  >;
};

export const FAKE_MAIL_KEY = "mail-key-Pq4.v8_Wn2+secretvalue/Yy=";

/** Two accounts with different folders and messages, to prove they stay apart. */
export const defaultMailAccounts = (): Record<string, MailAccountSeed> => ({
  "acc-a": {
    mailboxes: [
      {
        id: "a-inbox",
        name: "Inbox",
        parentId: null,
        role: "inbox",
        sortOrder: 1,
        totalEmails: 2,
        unreadEmails: 1,
        isSubscribed: true,
      },
      {
        id: "a-sent",
        name: "Sent",
        parentId: null,
        role: "sent",
        sortOrder: 2,
        totalEmails: 0,
        unreadEmails: 0,
        isSubscribed: true,
      },
    ],
    emails: [
      {
        id: "a-m1",
        mailboxIds: { "a-inbox": true },
        keywords: {},
        subject: "Quote for A",
        receivedAt: "2026-11-20T10:00:00Z",
        preview: "Hello from A",
        blobId: "a-blob1",
      },
      {
        id: "a-m2",
        mailboxIds: { "a-inbox": true },
        keywords: { $seen: true },
        subject: "Invoice for A",
        receivedAt: "2026-11-21T10:00:00Z",
        preview: "Second",
        blobId: "a-blob2",
      },
    ],
    blobs: {
      "a-blob1": { type: "message/rfc822", body: "Subject: Quote\r\n" },
    },
  },
  "acc-b": {
    mailboxes: [
      {
        id: "b-inbox",
        name: "Inbox",
        parentId: null,
        role: "inbox",
        sortOrder: 1,
        totalEmails: 1,
        unreadEmails: 1,
        isSubscribed: true,
      },
      {
        id: "b-clients",
        name: "Clients",
        parentId: "b-inbox",
        role: null,
        sortOrder: 5,
        totalEmails: 0,
        unreadEmails: 0,
        isSubscribed: false,
      },
    ],
    emails: [
      {
        id: "b-m1",
        mailboxIds: { "b-inbox": true },
        keywords: {},
        subject: "Private to B",
        receivedAt: "2026-11-22T10:00:00Z",
        preview: "Only B",
        blobId: "b-blob1",
      },
    ],
    blobs: { "b-blob1": { type: "text/plain", body: "secret of B" } },
  },
});

export type MailRequest = {
  method: string;
  url: string;
  hasAuthorization: boolean;
  body: unknown;
};

export async function startFakeMailServer(
  options: {
    key?: string;
    accounts?: Record<string, MailAccountSeed>;
    /** Capture of the accountIds that were asked, for isolation checks. */
    hostname?: string;
  } = {},
) {
  const key = options.key ?? FAKE_MAIL_KEY;
  const accounts = structuredClone(options.accounts ?? defaultMailAccounts());
  const requests: MailRequest[] = [];
  let authFailures = 0;
  let nextFolder = 1;
  const faults: number[] = [];

  function call(method: string, args: Json): [string, Json] {
    const account = accounts[args.accountId as string];
    if (!account) return ["error", { type: "accountNotFound" }];
    if (method === "Mailbox/get") {
      const props = args.properties as string[] | undefined;
      const counted = account.mailboxes.map((m) => {
        const inBox = account.emails.filter((e) => e.mailboxIds[m.id]);
        return {
          ...m,
          totalEmails: inBox.length,
          unreadEmails: inBox.filter(
            (e) => !(e.keywords as Record<string, boolean>)?.$seen,
          ).length,
        };
      });
      const list = counted.map((m) =>
        props
          ? (Object.fromEntries(
              Object.entries(m).filter(([k]) => props.includes(k)),
            ) as Json)
          : m,
      );
      return [
        method,
        { accountId: args.accountId, state: "m1", list, notFound: [] },
      ];
    }
    if (method === "Email/query") {
      const filter = (args.filter ?? {}) as Json;
      let found = account.emails.filter(
        (e) => !filter.inMailbox || e.mailboxIds[filter.inMailbox as string],
      );
      if (typeof filter.text === "string") {
        const needle = filter.text.toLowerCase();
        found = found.filter((e) =>
          String(e.subject).toLowerCase().includes(needle),
        );
      }
      const [sort] = (args.sort as Json[] | undefined) ?? [];
      const property = (sort?.property as string | undefined) ?? "receivedAt";
      const dir = sort?.isAscending === true ? 1 : -1;
      const key = (e: Email) =>
        property === "from"
          ? String(((e.from as Json[] | undefined)?.[0]?.email as string) ?? "")
          : property === "size"
            ? Number(e.size ?? 0)
            : String(e[property] ?? "");
      found = [...found].sort((x, y) => {
        const a = key(x);
        const b = key(y);
        return (a < b ? -1 : a > b ? 1 : 0) * dir;
      });
      const position = (args.position as number | undefined) ?? 0;
      const limit = (args.limit as number | undefined) ?? 50;
      return [
        method,
        {
          accountId: args.accountId,
          queryState: "q1",
          canCalculateChanges: false,
          position,
          ids: found.slice(position, position + limit).map((e) => e.id),
          total: found.length,
        },
      ];
    }
    if (method === "Email/get") {
      const ids = args.ids as string[];
      const props = args.properties as string[] | undefined;
      const list: Json[] = [];
      const notFound: string[] = [];
      for (const id of ids) {
        const e = account.emails.find((x) => x.id === id);
        if (!e) notFound.push(id);
        else {
          list.push(
            props
              ? Object.fromEntries(
                  Object.entries(e).filter(
                    ([k]) => k === "id" || props.includes(k),
                  ),
                )
              : e,
          );
        }
      }
      return [
        method,
        { accountId: args.accountId, state: "e1", list, notFound },
      ];
    }
    if (method === "Thread/get") {
      const list: Json[] = [];
      const notFound: string[] = [];
      for (const id of args.ids as string[]) {
        const emailIds = account.emails
          .filter((e) => e.threadId === id)
          .map((e) => e.id);
        if (emailIds.length === 0) notFound.push(id);
        else list.push({ id, emailIds });
      }
      return [
        method,
        { accountId: args.accountId, state: "t1", list, notFound },
      ];
    }
    if (method === "Email/set") {
      const updated: Record<string, null> = {};
      const notUpdated: Record<string, Json> = {};
      for (const [id, patch] of Object.entries(
        (args.update ?? {}) as Record<string, Json>,
      )) {
        const e = account.emails.find((x) => x.id === id);
        if (!e) {
          notUpdated[id] = { type: "notFound" };
          continue;
        }
        const unknownBox = Object.keys(patch).find(
          (path) =>
            path.startsWith("mailboxIds/") &&
            patch[path] === true &&
            !account.mailboxes.some((m) => m.id === path.split("/")[1]),
        );
        if (unknownBox) {
          notUpdated[id] = {
            type: "invalidProperties",
            properties: [unknownBox],
          };
          continue;
        }
        for (const [path, value] of Object.entries(patch)) {
          const [root, leaf] = path.split("/") as [string, string | undefined];
          const bag = e[root] as Record<string, unknown>;
          if (leaf === undefined) e[root] = value;
          else if (value === null) delete bag[leaf];
          else bag[leaf] = value;
        }
        updated[id] = null;
      }
      const destroyed: string[] = [];
      const notDestroyed: Record<string, Json> = {};
      for (const id of (args.destroy ?? []) as string[]) {
        const at = account.emails.findIndex((x) => x.id === id);
        if (at < 0) notDestroyed[id] = { type: "notFound" };
        else {
          account.emails.splice(at, 1);
          destroyed.push(id);
        }
      }
      return [
        method,
        {
          accountId: args.accountId,
          oldState: "e1",
          newState: "e2",
          updated,
          notUpdated,
          destroyed,
          notDestroyed,
        },
      ];
    }
    if (method === "Mailbox/set") {
      const created: Record<string, Json> = {};
      const notCreated: Record<string, Json> = {};
      const updated: Record<string, null> = {};
      const notUpdated: Record<string, Json> = {};
      const destroyed: string[] = [];
      const notDestroyed: Record<string, Json> = {};
      const taken = (name: string, parentId: unknown, except?: string) =>
        account.mailboxes.some(
          (m) =>
            m.id !== except &&
            m.name === name &&
            (m.parentId ?? null) === (parentId ?? null),
        );
      for (const [key, raw] of Object.entries(
        (args.create ?? {}) as Record<string, Json>,
      )) {
        if (typeof raw.name !== "string" || raw.name === "") {
          notCreated[key] = { type: "invalidProperties", properties: ["name"] };
        } else if (taken(raw.name, raw.parentId)) {
          notCreated[key] = {
            type: "invalidProperties",
            description: "A folder with this name already exists.",
          };
        } else {
          const id = `${args.accountId}-f${nextFolder++}`;
          account.mailboxes.push({
            id,
            name: raw.name,
            parentId: (raw.parentId as string | null) ?? null,
            role: null,
            sortOrder: 10,
            isSubscribed: true,
          });
          created[key] = { id };
        }
      }
      for (const [id, patch] of Object.entries(
        (args.update ?? {}) as Record<string, Json>,
      )) {
        const box = account.mailboxes.find((m) => m.id === id);
        if (!box) notUpdated[id] = { type: "notFound" };
        else {
          Object.assign(box, patch);
          updated[id] = null;
        }
      }
      for (const id of (args.destroy ?? []) as string[]) {
        const at = account.mailboxes.findIndex((m) => m.id === id);
        if (at < 0) notDestroyed[id] = { type: "notFound" };
        else if (account.emails.some((e) => e.mailboxIds[id])) {
          notDestroyed[id] = {
            type: "mailboxHasEmail",
            description: "Mailbox is not empty.",
          };
        } else {
          account.mailboxes.splice(at, 1);
          destroyed.push(id);
        }
      }
      return [
        method,
        {
          accountId: args.accountId,
          oldState: "m1",
          newState: "m2",
          created,
          notCreated,
          updated,
          notUpdated,
          destroyed,
          notDestroyed,
        },
      ];
    }
    return ["error", { type: "unknownMethod", description: method }];
  }

  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const text = Buffer.concat(chunks).toString("utf8");
      const body = text ? (JSON.parse(text) as Json) : null;
      const given = req.headers.authorization;
      requests.push({
        method: req.method ?? "",
        url: req.url ?? "",
        hasAuthorization: given !== undefined,
        body,
      });
      const send = (status: number, payload: unknown, type?: string) => {
        res.writeHead(status, {
          "content-type": type ?? "application/json",
        });
        res.end(
          typeof payload === "string" || Buffer.isBuffer(payload)
            ? payload
            : JSON.stringify(payload),
        );
      };
      const fault = faults.shift();
      if (fault !== undefined) return send(fault, { error: "injected" });
      if (given !== `Bearer ${key}`) {
        authFailures += 1;
        return send(401, {});
      }
      if (req.method === "GET" && req.url === "/jmap/session") {
        return send(200, {
          capabilities: {
            "urn:ietf:params:jmap:core": {},
            "urn:ietf:params:jmap:mail": {},
          },
          accounts: { admin: { name: "admin" } },
          primaryAccounts: {},
          apiUrl: "https://mail.cosmohpi.com/jmap/",
          state: "st1",
        });
      }
      if (req.method === "POST" && req.url === "/jmap" && body) {
        const [method, args, id] = (
          body.methodCalls as [string, Json, string][]
        )[0]!;
        const [name, answer] = call(method, args);
        return send(200, {
          sessionState: "st1",
          methodResponses: [[name, answer, id]],
        });
      }
      const download = /^\/jmap\/download\/([^/]+)\/([^/]+)\/[^/]+$/.exec(
        req.url ?? "",
      );
      if (req.method === "GET" && download) {
        const blob = accounts[download[1]!]?.blobs?.[download[2]!];
        if (!blob) return send(404, {});
        if (blob.status) return send(blob.status, {});
        return send(
          200,
          blob.base64 !== undefined
            ? Buffer.from(blob.base64, "base64")
            : blob.body,
          blob.type,
        );
      }
      return send(404, {});
    });
  });

  const host = options.hostname ?? "127.0.0.1";
  await new Promise<void>((resolve) => server.listen(0, host, resolve));
  const { port } = server.address() as AddressInfo;

  return {
    key,
    origin: `http://${host}:${port}`,
    requests,
    get authFailures() {
      return authFailures;
    },
    /** Account ids the CRM asked about in JMAP calls. */
    get accountsAsked() {
      return requests.flatMap((r) => {
        const calls = (r.body as { methodCalls?: [string, Json][] } | null)
          ?.methodCalls;
        return calls?.map(([, args]) => String(args.accountId)) ?? [];
      });
    },
    fail(...statuses: number[]) {
      faults.push(...statuses);
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

export type FakeMailServer = Awaited<ReturnType<typeof startFakeMailServer>>;
