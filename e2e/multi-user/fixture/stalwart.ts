import http from "node:http";
import type { AddressInfo } from "node:net";
import { startFakeAdminServer } from "../../../server/test/fixtures/stalwart-admin-server.ts";
import { accountFixture } from "../../../server/test/fixtures/stalwart-admin/objects.ts";
import {
  startFakeAuthServer,
  type FakeAccount,
} from "../../../server/test/fixtures/stalwart-auth-server.ts";
import {
  defaultMailAccounts,
  startFakeMailServer,
} from "../../../server/test/fixtures/jmap-mail-server.ts";
import { startFakeCalendarServer } from "../../../server/test/fixtures/jmap-calendar-server.ts";
import { startFakeJmapServer } from "../../../server/test/fixtures/jmap-server.ts";
import { ACCOUNTS } from "./accounts.ts";
import { accountsNamed } from "./attribution.ts";

// One Stalwart for the multi-user suite, built from the fakes the server tests
// already use (admin and sign-in, mail, calendar and CalDAV). They listen on
// loopback; this process is the only address the CRM image is given
// (STALWART_INTERNAL_URL) and sends each request to the right fake: the
// sign-in endpoint, DAV, blobs, and the JMAP method by its prefix.
//
// It is also the egress witness: every request the CRM makes is logged with the
// Host header it used, so a test can prove the image only talks to the internal
// Stalwart address. The log keeps the method, path and Host: never a header
// value, a body or a query string.
//
// Control routes (`/__fixture/*`) are for the test runner. They are not Stalwart
// and are never logged as CRM traffic.

export type LoggedRequest = {
  method: string;
  path: string;
  host: string;
  backend: string;
  status: number;
  /** Ids of the suite's accounts the request names (path, body or sign-in name). */
  accounts: string[];
};

export type FixtureOptions = {
  host: string;
  port: number;
  /** Administration key the CRM sends as Bearer. */
  key: string;
  /** Password of the three accounts. */
  password: string;
  /** Token of the CRM service account (contacts), sent as Bearer. */
  serviceToken: string;
};

/** Account that owns the shared address book (the service account). */
export const SERVICE_ACCOUNT_ID = "acc-service";

/** 120 messages in one folder; 3 with an attachment, all beyond the first page of 50. */
const ATTACHMENT_AT = [60, 90, 110];
const bulkMessages = () =>
  Array.from({ length: 120 }, (_, i) => ({
    id: `root-bulk-${i}`,
    mailboxIds: { "root-bulk": true },
    keywords: {},
    subject: ATTACHMENT_AT.includes(i)
      ? `Piece jointe ${ATTACHMENT_AT.indexOf(i) + 1}`
      : `Dossier ${i}`,
    receivedAt: new Date(Date.UTC(2026, 0, 1, 0, 0, 120 - i)).toISOString(),
    preview: `Apercu ${i}`,
    hasAttachment: ATTACHMENT_AT.includes(i),
    blobId: "root-blob1",
  }));

// INT-2: one invitation in its own folder. The topmost Authentication-Results
// names the host the CRM is told to use for Stalwart (its authserv-id), as our
// own server writes it, so the card shows a verified sender.
const INVITE_ICS = [
  "BEGIN:VCALENDAR",
  "METHOD:REQUEST",
  "VERSION:2.0",
  "BEGIN:VEVENT",
  "UID:e2e-invitation-1@example.com",
  "SEQUENCE:0",
  "DTSTART:20261210T140000Z",
  "DTEND:20261210T150000Z",
  "SUMMARY:Revue trimestrielle e2e",
  "LOCATION:Salle Pasteur",
  "ORGANIZER;CN=Alice Martin:mailto:alice@example.com",
  "ATTENDEE;PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:root@example.test",
  "END:VEVENT",
  "END:VCALENDAR",
  "",
].join("\r\n");

const inviteMessage = () => ({
  id: "root-invite",
  mailboxIds: { "root-invites": true },
  keywords: {},
  subject: "Invitation : Revue trimestrielle e2e",
  receivedAt: "2026-11-24T10:00:00Z",
  preview: "Invitation",
  from: [{ name: "Alice Martin", email: "alice@example.com" }],
  textBody: [
    {
      partId: "1",
      blobId: "root-invite-blob",
      name: "invite.ics",
      type: "text/calendar",
    },
  ],
  "header:Authentication-Results:asText:all": [
    `${process.env.E2E_CRM_STALWART_HOST ?? "127.0.0.1"}; dkim=pass header.d=example.com`,
  ],
});

// A table-based newsletter in its own folder: spacer cells beside a text cell,
// a short code, and one very long unbroken URL (reader layout spec 45).
const READER_HTML = `<table width="600" style="width:600px"><tr>
<td width="100" style="width:100px"></td>
<td id="text">Saisissez ce code de confirmation : <b id="code">048213</b></td>
<td width="100" style="width:100px"></td>
</tr></table>
<p id="long">https://exemple.fr/${"a".repeat(300)}</p>`;

const readerMessage = () => ({
  id: "root-reader",
  mailboxIds: { "root-reader": true },
  keywords: {},
  subject: "Newsletter en tableau",
  receivedAt: "2026-11-25T10:00:00Z",
  preview: "Saisissez ce code de confirmation",
  from: [{ name: "Lecteur Test", email: "lecteur45@exemple.fr" }],
  htmlBody: [{ partId: "html", type: "text/html" }],
  textBody: [{ partId: "text", type: "text/plain" }],
  bodyValues: {
    html: { value: READER_HTML },
    text: { value: "Saisissez ce code de confirmation : 048213" },
  },
});

const rootMailbox = () => ({
  address: "root@example.test",
  identities: [
    {
      id: "root-id1",
      name: "Root",
      email: "root@example.test",
      textSignature: "",
      htmlSignature: "",
    },
  ],
  mailboxes: [
    {
      id: "root-inbox",
      name: "Inbox",
      parentId: null,
      role: "inbox",
      sortOrder: 1,
      totalEmails: 1,
      unreadEmails: 1,
      isSubscribed: true,
    },
    {
      id: "root-archive",
      name: "Archive",
      parentId: null,
      role: "archive",
      sortOrder: 2,
      totalEmails: 0,
      unreadEmails: 0,
      isSubscribed: true,
    },
    {
      id: "root-trash",
      name: "Trash",
      parentId: null,
      role: "trash",
      sortOrder: 3,
      totalEmails: 0,
      unreadEmails: 0,
      isSubscribed: true,
    },
    {
      id: "root-bulk",
      name: "Dossiers",
      parentId: null,
      role: null,
      sortOrder: 5,
      totalEmails: 120,
      unreadEmails: 120,
      isSubscribed: true,
    },
    {
      id: "root-invites",
      name: "Invitations",
      parentId: null,
      role: null,
      sortOrder: 6,
      totalEmails: 1,
      unreadEmails: 1,
      isSubscribed: true,
    },
    {
      id: "root-reader",
      name: "Lecteur",
      parentId: null,
      role: null,
      sortOrder: 7,
      totalEmails: 1,
      unreadEmails: 1,
      isSubscribed: true,
    },
  ],
  emails: [
    ...bulkMessages(),
    readerMessage(),
    inviteMessage(),
    {
      id: "root-m1",
      mailboxIds: { "root-inbox": true },
      keywords: {},
      subject: "Private to root",
      receivedAt: "2026-11-23T10:00:00Z",
      preview: "Only root",
      from: [{ name: "Alice Martin", email: "alice@example.com" }],
      blobId: "root-blob1",
    },
  ],
  blobs: {
    "root-blob1": { type: "text/plain", body: "secret of root" },
    "root-invite-blob": { type: "text/calendar", body: INVITE_ICS },
  },
});

const contactMailbox = () => ({
  address: "contact@example.test",
  identities: [
    {
      id: "contact-id1",
      name: "Contact",
      email: "contact@example.test",
      textSignature: "",
      htmlSignature: "",
    },
  ],
  mailboxes: [
    {
      id: "contact-inbox",
      name: "Inbox",
      parentId: null,
      role: "inbox",
      sortOrder: 1,
      totalEmails: 1,
      unreadEmails: 1,
      isSubscribed: true,
    },
    {
      id: "contact-drafts",
      name: "Drafts",
      parentId: null,
      role: "drafts",
      sortOrder: 6,
      isSubscribed: true,
    },
    {
      id: "contact-sent",
      name: "Sent",
      parentId: null,
      role: "sent",
      sortOrder: 7,
      isSubscribed: true,
    },
  ],
  emails: [
    {
      id: "contact-m1",
      mailboxIds: { "contact-inbox": true },
      keywords: {},
      subject: "Quote request from a prospect",
      receivedAt: "2026-11-30T10:00:00Z",
      preview: "Only the contact box",
      blobId: "contact-blob1",
    },
  ],
  blobs: { "contact-blob1": { type: "text/plain", body: "contact box" } },
});

/** A mailbox that exists with an empty Inbox, for accounts no spec reads mail from. */
const emptyMailbox = (id: string, address: string) => ({
  address,
  identities: [
    {
      id: `${id}-id1`,
      name: id,
      email: address,
      textSignature: "",
      htmlSignature: "",
    },
  ],
  mailboxes: [
    {
      id: `${id}-inbox`,
      name: "Inbox",
      parentId: null,
      role: "inbox",
      sortOrder: 1,
      totalEmails: 0,
      unreadEmails: 0,
      isSubscribed: true,
    },
  ],
  emails: [],
  blobs: {},
});

function readBody(req: http.IncomingMessage): Promise<Buffer> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks)));
  });
}

/** The JMAP method a request calls first, to choose the fake that answers. */
function firstMethod(body: Buffer): string {
  try {
    const parsed = JSON.parse(body.toString("utf8")) as {
      methodCalls?: [string, unknown, string][];
    };
    return parsed.methodCalls?.[0]?.[0] ?? "";
  } catch {
    return "";
  }
}

export async function startStalwartFixture(options: FixtureOptions) {
  const { key, password } = options;

  const signIn: Record<string, FakeAccount> = {};
  for (const account of ACCOUNTS) signIn[account.email] = { password };
  const auth = await startFakeAuthServer(signIn);

  const admin = await startFakeAdminServer({
    key,
    // A password set in Administration signs the account in, as on Stalwart.
    onPassword: (name, secret) => {
      const account = ACCOUNTS.find((a) => a.name === name);
      if (account) signIn[account.email] = { password: secret };
    },
  });
  for (const account of ACCOUNTS) {
    admin.seed("x:Account", {
      ...structuredClone(accountFixture),
      id: account.id,
      name: account.name,
      description: account.name,
      emailAddress: account.email,
      // The root account holds one alias, so the Serveur screen has one to list.
      ...(account.key === "root"
        ? {
            aliases: {
              "0": {
                name: "postmaster",
                domainId: "b",
                enable: true,
                description: null,
              },
            },
          }
        : {}),
    });
  }
  // A shared mailbox that exists in Stalwart only: no CRM `users` row, no
  // sign-in. The super-admin still opens it from the mailbox picker.
  admin.seed("x:Account", {
    ...structuredClone(accountFixture),
    id: "acc-contact",
    name: "contact",
    description: "contact",
    emailAddress: "contact@example.test",
  });
  // An account Stalwart knows but whose mail account holds no mailbox: its
  // folder list is empty, which the mail screen shows as a quiet state.
  admin.seed("x:Account", {
    ...structuredClone(accountFixture),
    id: "acc-empty",
    name: "vide",
    description: "vide",
    emailAddress: "vide@example.test",
  });
  // A group (an address whose members are accounts) and a mailing list.
  admin.seed("x:Account", {
    ...structuredClone(accountFixture),
    "@type": "Group",
    id: "grp-team",
    name: "equipe",
    description: "Equipe",
    emailAddress: "equipe@cosmohpi.com",
    credentials: {},
  });
  admin.seed("x:MailingList", {
    id: "list-news",
    name: "annonces",
    description: null,
    domainId: "b",
    emailAddress: "annonces@cosmohpi.com",
    aliases: {},
    recipients: { "bob@example.org": true },
  });

  const mailAccounts = {
    ...defaultMailAccounts(),
    "acc-root": rootMailbox(),
  };
  // A can save drafts and send (both need a Drafts folder).
  mailAccounts["acc-a"]!.mailboxes.push({
    id: "a-drafts",
    name: "Drafts",
    parentId: null,
    role: "drafts",
    sortOrder: 6,
    isSubscribed: true,
  });
  mailAccounts["acc-contact"] = contactMailbox();
  // acc-c is the access-denied account. Its mailbox is synthetic: real but
  // empty (no folders), so the mail screen shows its quiet "Aucun dossier"
  // state instead of an error.
  mailAccounts["acc-c"] = emptyMailbox("c", "c@example.test");
  // alice@cosmohpi.com ("d") is healthy by default. Only the mail shell spec
  // breaks it, through /__fixture/break-mail-account, to prove the
  // "Boîte indisponible" state; it restores it when done, so every other spec
  // (the UI sweep included) sees a nominal mailbox.
  mailAccounts["d"] = emptyMailbox("d", "alice@cosmohpi.com");
  const mail = await startFakeMailServer({ key, accounts: mailAccounts });
  const calendar = await startFakeCalendarServer({
    key,
    accounts: ACCOUNTS.map((a) => a.id),
  });

  // Contacts: ContactCard and AddressBook, from the same fake the server tests
  // use. The service token reads and writes as the account owner; the
  // administration key (which creates and shares the book) has full access.
  const contacts = await startFakeJmapServer({
    token: options.serviceToken,
    adminKey: key,
    accountId: SERVICE_ACCOUNT_ID,
  });

  const origins = {
    auth: auth.url,
    contacts: contacts.origin,
    admin: admin.origin,
    mail: mail.origin,
    calendar: calendar.origin,
  };
  const log: LoggedRequest[] = [];

  async function forward(
    req: http.IncomingMessage,
    res: http.ServerResponse,
    backend: keyof typeof origins,
    body: Buffer,
  ): Promise<number> {
    const target = new URL(req.url ?? "/", origins[backend]);
    return new Promise((resolve) => {
      const out = http.request(
        target,
        { method: req.method, headers: { ...req.headers, host: target.host } },
        (answer) => {
          res.writeHead(answer.statusCode ?? 502, answer.headers);
          answer.pipe(res);
          answer.on("end", () => resolve(answer.statusCode ?? 502));
        },
      );
      out.on("error", () => {
        res.writeHead(502).end();
        resolve(502);
      });
      out.end(body);
    });
  }

  function chooseBackend(
    req: http.IncomingMessage,
    body: Buffer,
  ): keyof typeof origins | "contactsSession" | "wellKnown" | undefined {
    const path = (req.url ?? "").split("?")[0]!;
    // The contacts client asks here first; the answer is a 404, so it falls back to /jmap/session.
    if (req.method === "GET" && path === "/.well-known/jmap")
      return "wellKnown";
    if (req.method === "POST" && path === "/api/auth") return "auth";
    if (path.startsWith("/dav/")) return "calendar";
    if (path.startsWith("/jmap/upload/") || path.startsWith("/jmap/download/"))
      return "mail";
    if (req.method === "GET" && path === "/jmap/session") {
      return req.headers.authorization === `Bearer ${options.serviceToken}`
        ? "contactsSession"
        : "admin";
    }
    if (req.method === "POST" && path === "/jmap") {
      const method = firstMethod(body);
      if (method.startsWith("x:")) return "admin";
      if (method.startsWith("ContactCard") || method.startsWith("AddressBook"))
        return "contacts";
      if (method.startsWith("Calendar")) return "calendar";
      return "mail";
    }
    return undefined;
  }

  const json = (res: http.ServerResponse, value: unknown) => {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(value));
  };

  /** Test-runner routes: what the fixture saw, and what it holds. */
  function control(
    url: URL,
    req: http.IncomingMessage,
    res: http.ServerResponse,
  ) {
    const path = url.pathname;
    if (req.method === "POST" && path === "/__fixture/reset-log") {
      log.length = 0;
      return json(res, { ok: true });
    }
    if (
      req.method === "POST" &&
      (path === "/__fixture/break-mail-account" ||
        path === "/__fixture/heal-mail-account")
    ) {
      const id = url.searchParams.get("account") ?? "";
      if (id !== "d") return json(res, { ok: false });
      if (path.endsWith("break-mail-account")) mail.breakAccount(id);
      else mail.healAccount(id);
      return json(res, { ok: true });
    }
    if (path === "/__fixture/log") return json(res, { requests: log });
    if (path === "/__fixture/state") {
      return json(res, {
        davInvitations: calendar.davInvitations,
        externalAttendees: calendar.externalAttendees,
        sentReplies: calendar.sentReplies,
        mailSubmissions: mail.submissions.length,
        // The last message handed to Stalwart, as stored (for signature checks).
        lastSubmission: JSON.stringify(mail.submissions.at(-1)?.email ?? null),
        crmAuthRequests: auth.requests.length,
      });
    }
    if (path === "/__fixture/dav-event") {
      const text = calendar.davEvent(
        url.searchParams.get("account") ?? "",
        url.searchParams.get("uid") ?? "",
      );
      return json(res, { text: text ?? null });
    }
    if (req.method === "POST" && path === "/__fixture/seed-event") {
      // An event placed straight in an account's calendar, as an invitation
      // from another account would be once Stalwart has delivered it.
      void readBody(req).then((raw) => {
        const { account, event } = JSON.parse(raw.toString("utf8")) as {
          account: string;
          event: Record<string, unknown>;
        };
        json(res, { id: calendar.seed(account, event) });
      });
      return;
    }
    if (req.method === "POST" && path === "/__fixture/unseed-event") {
      // Removes an event placed by seed-event, so a spec can leave the shared
      // calendar as it found it.
      readBody(req)
        .then((raw) => {
          let parsed: unknown;
          try {
            parsed = JSON.parse(raw.toString("utf8"));
          } catch {
            res.writeHead(400).end("unseed-event needs a JSON body");
            return;
          }
          const body = parsed as { account?: unknown; id?: unknown } | null;
          if (
            typeof body !== "object" ||
            body === null ||
            typeof body.account !== "string" ||
            typeof body.id !== "string"
          ) {
            res.writeHead(400).end("unseed-event needs string account and id");
            return;
          }
          calendar.unseed(body.account, body.id);
          json(res, { ok: true });
        })
        .catch(() => {
          res.writeHead(400).end("unseed-event body could not be read");
        });
      return;
    }
    if (path === "/__fixture/app-password-accepted") {
      return json(res, {
        accepted: admin.appPasswordAccepted(
          url.searchParams.get("account") ?? "",
          url.searchParams.get("secret") ?? "",
        ),
      });
    }
    res.writeHead(404).end();
  }

  const server = http.createServer((req, res) => {
    void (async () => {
      const url = new URL(req.url ?? "/", "http://fixture.invalid");
      if (url.pathname.startsWith("/__fixture/")) {
        return control(url, req, res);
      }
      const body = await readBody(req);
      const backend = chooseBackend(req, body);
      const entry: LoggedRequest = {
        method: req.method ?? "",
        path: url.pathname,
        host: req.headers.host ?? "",
        backend: backend ?? "none",
        status: 404,
        accounts: accountsNamed(url.pathname, body, req.headers.authorization),
      };
      // Contacts traffic is the service account's: attributed, never anonymous.
      if (
        backend === "contactsSession" ||
        backend === "wellKnown" ||
        backend === "contacts"
      )
        entry.accounts.push(SERVICE_ACCOUNT_ID);
      log.push(entry);
      if (!backend) {
        res.writeHead(404).end();
        return;
      }
      if (backend === "wellKnown") {
        entry.backend = "contacts";
        res.writeHead(404).end();
        return;
      }
      if (backend === "contactsSession") {
        // The session of the service account: its API address is this process
        // (the name the CRM used to reach it), never the fake's own port.
        entry.backend = "contacts";
        entry.status = 200;
        return json(res, {
          capabilities: {
            "urn:ietf:params:jmap:core": {
              maxObjectsInGet: 500,
              maxCallsInRequest: 16,
            },
            "urn:ietf:params:jmap:contacts": {},
          },
          accounts: {
            [SERVICE_ACCOUNT_ID]: { name: "service", isPersonal: true },
          },
          primaryAccounts: {
            "urn:ietf:params:jmap:contacts": SERVICE_ACCOUNT_ID,
          },
          username: "service@example.test",
          apiUrl: `http://${req.headers.host}/jmap`,
          state: "sess-1",
        });
      }
      entry.status = await forward(req, res, backend, body);
    })();
  });
  await new Promise<void>((resolve) =>
    server.listen(options.port, options.host, resolve),
  );
  const { port } = server.address() as AddressInfo;

  return {
    port,
    log,
    close: async () => {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      await Promise.all([
        auth.close(),
        admin.close(),
        mail.close(),
        calendar.close(),
        contacts.close(),
      ]);
    },
  };
}
