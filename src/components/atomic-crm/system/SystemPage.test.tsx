import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { HttpError } from "ra-core";

import { StoryWrapper } from "@/test/StoryWrapper";
import type { Db } from "../providers/fakerest/dataGenerator/types";
import { Sidebar } from "../layout/Sidebar";
import { WithShellMessages } from "../layout/withShellMessages";
import { SystemPage } from "./SystemPage";
import type {
  IpEntry,
  LogAnswer,
  ReportDetail,
  Sender,
  SpamLearning,
  SpamSettings,
  SystemApi,
} from "./systemApi";

const data = {
  users: [
    { id: 1, email: "root@example.test", role: "super-admin" },
    { id: 2, email: "bob@example.test", role: "user" },
  ],
} as unknown as Partial<Db>;

const signedInAs = (email: string) => ({
  getIdentity: async () => ({ id: email, fullName: email }),
});

const report: ReportDetail = {
  id: "r1",
  family: "dmarc",
  direction: "received",
  organization: "google.com",
  reportId: "g-1",
  domain: "cosmohpi.com",
  from: "noreply-dmarc@google.com",
  subject: "Report",
  at: "2026-11-29T00:00:00Z",
  deliverAt: null,
  dateRangeStart: "2026-11-28T00:00:00Z",
  dateRangeEnd: "2026-11-29T00:00:00Z",
  passed: 9,
  failed: 1,
  records: [
    {
      sourceIp: "203.0.113.7",
      count: 10,
      headerFrom: "cosmohpi.com",
      envelopeFrom: "cosmohpi.com",
      disposition: "none",
      dkim: "pass",
      spf: "fail",
    },
  ],
  policies: [],
};

type Calls = { ipAdds: string[]; senderAdds: string[]; removed: string[] };

/** In-memory stand-in for the server routes (the real ones are tested in server/test). */
const fakeApi = (
  overrides: Partial<SystemApi> = {},
): SystemApi & { calls: Calls } => {
  const calls: Calls = { ipAdds: [], senderAdds: [], removed: [] };
  let settings: SpamSettings = {
    enabled: true,
    scoreSpam: 5,
    scoreReject: 10,
    scoreDiscard: 15,
    greylistForMs: 86_400_000,
    trustContacts: true,
    trustReplies: true,
  };
  let learning: SpamLearning = {
    learnHamFromCard: true,
    learnHamFromReply: true,
    learnSpamFromRblHits: 2,
    learnSpamFromTraps: true,
    minHamSamples: 200,
    minSpamSamples: 200,
    holdSamplesForMs: 1,
    reservoirCapacity: 1000,
    trainIntervalMs: null,
    samples: 42,
  };
  const ips: Record<string, IpEntry[]> = { allow: [], block: [] };
  const senders: Record<string, Sender[]> = { allow: [], block: [] };
  let n = 0;
  return {
    calls,
    getSettings: async () => settings,
    updateSettings: async (patch) => (settings = { ...settings, ...patch }),
    getLearning: async () => learning,
    updateLearning: async (patch) => (learning = { ...learning, ...patch }),
    listAccounts: async () => [
      { id: "acc-a", email: "a@example.test" },
      { id: "acc-root", email: "root@example.test" },
    ],
    listSenders: async (_a, list) => senders[list]!,
    addSender: async (_a, list, address) => {
      calls.senderAdds.push(`${list}:${address}`);
      const s = { id: `s${(n += 1)}`, address };
      senders[list]!.push(s);
      return s;
    },
    removeSender: async (_a, list, id) => {
      calls.removed.push(`sender:${id}`);
      senders[list] = senders[list]!.filter((s) => s.id !== id);
      return null;
    },
    listIps: async (list) => ips[list]!,
    addIp: async (list, address) => {
      calls.ipAdds.push(`${list}:${address}`);
      const e = {
        id: `i${(n += 1)}`,
        address,
        createdAt: "2026-11-30T00:00:00Z",
        expiresAt: null,
        reason: null,
      };
      ips[list]!.push(e);
      return e;
    },
    removeIp: async (list, id) => {
      calls.removed.push(`ip:${id}`);
      ips[list] = ips[list]!.filter((e) => e.id !== id);
      return null;
    },
    listReports: async () => ({ total: 1, items: [report] }),
    getReport: async () => report,
    listLogs: async ({ level, q }): Promise<LogAnswer> => ({
      lines: [
        {
          timestamp: "2026-11-30T10:00:00Z",
          level: "error",
          event: "smtp.connection-error",
          details: "connection refused by peer",
        },
        {
          timestamp: "2026-11-30T09:00:00Z",
          level: "info",
          event: "http.request",
          details: "GET /healthz",
        },
      ].filter(
        (l) => (!level || l.level === level) && (!q || l.details.includes(q)),
      ),
      scanned: 2,
      total: 2,
      partial: false,
    }),
    listCertificates: async () => ({
      certificates: [
        {
          id: "c1",
          issuer: "Let's Encrypt",
          names: ["mail.cosmohpi.com"],
          notValidBefore: "2026-10-01T00:00:00Z",
          notValidAfter: "2027-01-01T00:00:00Z",
          daysLeft: 32,
          status: "valid",
        },
      ],
      acmeProviders: [],
    }),
    ...overrides,
  };
};

const Screen = ({
  email,
  api,
  menu = false,
}: {
  email: string;
  api: SystemApi;
  menu?: boolean;
}) => (
  <StoryWrapper data={data} authProvider={signedInAs(email)}>
    <WithShellMessages>
      {/* The shell's own layout: a stacked, viewport-tall sticky sidebar
          would cover the page and swallow clicks on its left column. */}
      <div className="min-h-dvh md:flex">
        {menu && <Sidebar />}
        <main className="min-w-0 flex-1 p-6">
          <SystemPage api={api} />
        </main>
      </div>
    </WithShellMessages>
  </StoryWrapper>
);

const openTab = (name: string) => page.getByRole("tab", { name }).click();

describe("Antispam and system screen", () => {
  it("shows neither the page nor its menu entry to a plain user", async () => {
    const screen = await render(
      <Screen email="bob@example.test" api={fakeApi()} menu />,
    );
    await expect
      .element(screen.getByRole("link", { name: "Contacts" }))
      .toBeVisible();
    await expect
      .element(screen.getByRole("heading", { name: "Antispam and system" }))
      .not.toBeInTheDocument();
  });

  it("lists the received DMARC reports with their records, and has no backups tab", async () => {
    const screen = await render(
      <Screen email="root@example.test" api={fakeApi()} />,
    );
    await expect.element(screen.getByText("203.0.113.7")).toBeVisible();
    await expect.element(screen.getByText("1 failed")).toBeVisible();
    await expect
      .element(screen.getByRole("tab", { name: /backup/i }))
      .not.toBeInTheDocument();
  });

  it("saves a threshold through the server and shows the saved value", async () => {
    const api = fakeApi();
    const screen = await render(<Screen email="root@example.test" api={api} />);
    await openTab("Antispam");
    const field = page.getByLabelText("Mark as spam from a score of");
    await expect.element(field).toHaveValue(5);
    await field.fill("6.5");
    await page.getByRole("button", { name: "Save" }).first().click();
    await expect.element(screen.getByText("Saved.").first()).toBeVisible();
    expect((await api.getSettings()).scoreSpam).toBe(6.5);
  });

  it("adds an IP and a sender to the allow list, then removes them", async () => {
    const api = fakeApi();
    const screen = await render(<Screen email="root@example.test" api={api} />);
    await openTab("Antispam");
    const input = page.getByLabelText("Address, domain or IP to allow");
    await expect.element(input).toBeVisible();
    await input.fill("198.51.100.0/24");
    await page.getByRole("button", { name: "Add" }).first().click();
    await expect.element(screen.getByText("198.51.100.0/24")).toBeVisible();
    await input.fill("partner.example");
    await page.getByRole("button", { name: "Add" }).first().click();
    await expect.element(screen.getByText("@partner.example")).toBeVisible();
    expect(api.calls).toMatchObject({
      ipAdds: ["allow:198.51.100.0/24"],
      senderAdds: ["allow:@partner.example"],
    });

    await page.getByRole("button", { name: "Remove 198.51.100.0/24" }).click();
    await expect
      .element(screen.getByText("198.51.100.0/24"))
      .not.toBeInTheDocument();
  });

  it("saves the learning options and shows the number of samples", async () => {
    const api = fakeApi();
    const screen = await render(<Screen email="root@example.test" api={api} />);
    await openTab("Antispam");
    await expect
      .element(screen.getByText("Training samples held: 42"))
      .toBeVisible();
    await page
      .getByLabelText("Good messages needed before training")
      .fill("300");
    await page.getByRole("button", { name: "Save" }).last().click();
    await expect.element(screen.getByText("Saved.").last()).toBeVisible();
    expect((await api.getLearning()).minHamSamples).toBe(300);
  });

  it("filters the logs by level and by text through the server", async () => {
    const screen = await render(
      <Screen email="root@example.test" api={fakeApi()} />,
    );
    await openTab("Logs");
    await expect.element(screen.getByText("GET /healthz")).toBeVisible();
    await page.getByRole("tab", { name: "Errors" }).click();
    await expect
      .element(screen.getByText("connection refused by peer"))
      .toBeVisible();
    await expect
      .element(screen.getByText("GET /healthz"))
      .not.toBeInTheDocument();
  });

  it("shows a plain empty state, not the raw error, when the log server is down", async () => {
    const screen = await render(
      <Screen
        email="root@example.test"
        api={fakeApi({
          listLogs: async () => {
            throw new HttpError("Stalwart unavailable (503)", 503);
          },
        })}
      />,
    );
    await openTab("Logs");
    await expect.element(screen.getByText("Logs unavailable")).toBeVisible();
    await expect
      .element(screen.getByRole("button", { name: "Try again" }))
      .toBeVisible();
    await expect
      .element(screen.getByText("Stalwart unavailable (503)"))
      .not.toBeInTheDocument();
  });

  it("lists the certificates with their state", async () => {
    const screen = await render(
      <Screen email="root@example.test" api={fakeApi()} />,
    );
    await openTab("Certificates");
    await expect.element(screen.getByText("mail.cosmohpi.com")).toBeVisible();
    await expect.element(screen.getByText("Valid")).toBeVisible();
  });

  it("preselects the signed-in user's own account for sender entries", async () => {
    await render(<Screen email="root@example.test" api={fakeApi()} />);
    await openTab("Antispam");
    await expect
      .element(
        page.getByRole("combobox", { name: /Account for sender entries/ }),
      )
      .toHaveValue("acc-root");
  });

  it("carries the focus outline on the field container, not on the control", async () => {
    await render(<Screen email="root@example.test" api={fakeApi()} />);
    await openTab("Antispam");
    const field = page.getByLabelText("Mark as spam from a score of");
    await expect.element(field).toBeVisible();
    const control = field.element() as HTMLInputElement;
    control.focus();
    const box = control.closest('[data-slot="field"]') as HTMLElement;
    await expect.poll(() => getComputedStyle(box).outlineWidth).toBe("2px");
    expect(getComputedStyle(control).outlineWidth).toBe("0px");
  });
});
