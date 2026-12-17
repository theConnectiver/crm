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

type Calls = {
  ipAdds: string[];
  senderAdds: string[];
  removed: string[];
  settingPatches: Partial<SpamSettings>[];
  learningPatches: Partial<SpamLearning>[];
};

/** In-memory stand-in for the server routes (the real ones are tested in server/test). */
const fakeApi = (
  overrides: Partial<SystemApi> = {},
): SystemApi & { calls: Calls } => {
  const calls: Calls = {
    ipAdds: [],
    senderAdds: [],
    removed: [],
    settingPatches: [],
    learningPatches: [],
  };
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
    updateSettings: async (patch) => {
      calls.settingPatches.push(patch);
      return (settings = { ...settings, ...patch });
    },
    getLearning: async () => learning,
    updateLearning: async (patch) => {
      calls.learningPatches.push(patch);
      return (learning = { ...learning, ...patch });
    },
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
    listVitals: async () => [],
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

const stepper = (label: string) =>
  page.getByRole("group", { name: label, exact: true });
const step = (label: string, direction: "Increase" | "Decrease") =>
  stepper(label).getByRole("button", {
    name: `${direction}: ${label}`,
    exact: true,
  });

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

  it("saves a score step with one patch and one toast, and draws no save button", async () => {
    const api = fakeApi();
    await render(<Screen email="root@example.test" api={api} />);
    await openTab("Antispam");
    const label = "Mark as spam from a score of";
    await expect
      .element(stepper(label).getByText("5", { exact: true }))
      .toBeVisible();
    await step(label, "Increase").click();
    await expect
      .element(stepper(label).getByText("5,5", { exact: true }))
      .toBeVisible();
    await expect.element(page.getByText("Saved.")).toBeVisible();
    expect(api.calls.settingPatches).toEqual([{ scoreSpam: 5.5 }]);
    expect((await api.getSettings()).scoreSpam).toBe(5.5);
    expect(document.querySelectorAll("[data-sonner-toast]")).toHaveLength(1);
    await expect
      .element(page.getByRole("button", { name: "Save" }))
      .not.toBeInTheDocument();
  });

  it("groups the options as switch rows under three titles, with no checkbox and no native select", async () => {
    await render(<Screen email="root@example.test" api={fakeApi()} />);
    await openTab("Antispam");
    for (const name of [
      "Thresholds",
      "Always allow and always block",
      "Learning",
    ]) {
      await expect
        .element(page.getByRole("heading", { name, level: 2 }))
        .toBeVisible();
    }
    await expect
      .element(page.getByRole("switch", { name: "Spam filter on" }))
      .toBeVisible();
    await expect
      .element(
        page.getByRole("switch", { name: "Learn spam from trap addresses" }),
      )
      .toBeVisible();
    expect(page.getByRole("switch").elements().length).toBeGreaterThanOrEqual(
      5,
    );
    expect(page.getByRole("checkbox").elements()).toHaveLength(0);
    expect(document.querySelector("select")).toBeNull();
  });

  it("sends one patch and shows one toast for a switch", async () => {
    const api = fakeApi();
    await render(<Screen email="root@example.test" api={api} />);
    await openTab("Antispam");
    const trust = page.getByRole("switch", {
      name: "Trust replies to sent messages",
    });
    await expect.element(trust).toHaveAttribute("aria-checked", "true");
    await trust.click();
    await expect.element(trust).toHaveAttribute("aria-checked", "false");
    await expect.element(page.getByText("Saved.")).toBeVisible();
    expect(api.calls.settingPatches).toEqual([{ trustReplies: false }]);
    expect(document.querySelectorAll("[data-sonner-toast]")).toHaveLength(1);
  });

  it("turns greylisting off with null and back on with a delay of 5 minutes", async () => {
    const api = fakeApi();
    await render(<Screen email="root@example.test" api={api} />);
    await openTab("Antispam");
    const delay = "Greylisting delay, in minutes";
    await expect.element(stepper(delay)).toBeVisible();
    const grey = page.getByRole("switch", {
      name: "Delay unknown senders (greylisting)",
    });
    await grey.click();
    await expect.element(stepper(delay)).not.toBeInTheDocument();
    await grey.click();
    await expect
      .element(stepper(delay).getByText("5 min", { exact: true }))
      .toBeVisible();
    expect(api.calls.settingPatches).toEqual([
      { greylistForMs: null },
      { greylistForMs: 300_000 },
    ]);
  });

  it("puts the switch back and says so when the server does not answer", async () => {
    const api = fakeApi({
      updateSettings: async () => {
        throw new HttpError("Stalwart unavailable (503)", 503);
      },
    });
    await render(<Screen email="root@example.test" api={api} />);
    await openTab("Antispam");
    const filter = page.getByRole("switch", { name: "Spam filter on" });
    await filter.click();
    await expect
      .element(
        page.getByText(
          "The mail server does not answer. Try again in a moment.",
        ),
      )
      .toBeVisible();
    await expect.element(filter).toHaveAttribute("aria-checked", "true");
    await expect
      .element(page.getByText("Stalwart unavailable (503)"))
      .not.toBeInTheDocument();
  });

  it("shows an error state with a retry when the thresholds cannot load, then loads them", async () => {
    let attempts = 0;
    const base = fakeApi();
    const api = fakeApi({
      getSettings: async () => {
        attempts += 1;
        if (attempts === 1) {
          throw new HttpError("Stalwart unavailable (503)", 503);
        }
        return base.getSettings();
      },
    });
    await render(<Screen email="root@example.test" api={api} />);
    await openTab("Antispam");
    await expect.element(page.getByText("Cannot load the data")).toBeVisible();
    await page.getByRole("button", { name: "Try again" }).click();
    await expect
      .element(page.getByRole("switch", { name: "Spam filter on" }))
      .toBeVisible();
    expect(attempts).toBe(2);
  });

  it.each([360, 390, 430])(
    "keeps switch and stepper rows at 56 px or more, with 44 px buttons, at %i px",
    async (width) => {
      await page.viewport(width, 844);
      try {
        await render(<Screen email="root@example.test" api={fakeApi()} />);
        await openTab("Antispam");
        await expect
          .element(
            page.getByRole("switch", {
              name: "Learn spam from trap addresses",
            }),
          )
          .toBeVisible();
        const rows = [
          ...document.querySelectorAll<HTMLElement>(
            '[data-slot="switch-row"], [data-slot="stepper-row"]',
          ),
        ];
        expect(rows.length).toBeGreaterThanOrEqual(12);
        for (const row of rows) {
          expect(row.getBoundingClientRect().height).toBeGreaterThanOrEqual(56);
        }
        const buttons = [
          ...document.querySelectorAll<HTMLElement>(
            '[data-slot="stepper-row"] button',
          ),
        ];
        expect(buttons.length).toBeGreaterThanOrEqual(12);
        for (const button of buttons) {
          const box = button.getBoundingClientRect();
          expect(box.width).toBeGreaterThanOrEqual(44);
          expect(box.height).toBeGreaterThanOrEqual(44);
        }
      } finally {
        await page.viewport(1280, 800);
      }
    },
  );

  it("adds an IP and a sender to the allow list", async () => {
    const api = fakeApi();
    await render(<Screen email="root@example.test" api={api} />);
    await openTab("Antispam");
    const input = page.getByLabelText("Address, domain or IP to allow");
    await expect.element(input).toBeVisible();
    await input.fill("198.51.100.0/24");
    await page.getByRole("button", { name: "Add" }).first().click();
    await expect
      .element(page.getByText("198.51.100.0/24", { exact: true }))
      .toBeVisible();
    await input.fill("partner.example");
    await page.getByRole("button", { name: "Add" }).first().click();
    await expect
      .element(page.getByText("@partner.example", { exact: true }))
      .toBeVisible();
    expect(api.calls).toMatchObject({
      ipAdds: ["allow:198.51.100.0/24"],
      senderAdds: ["allow:@partner.example"],
    });
  });

  it("hides a removed entry at once and puts it back on Undo without sending a delete", async () => {
    const api = fakeApi();
    await render(<Screen email="root@example.test" api={api} />);
    await openTab("Antispam");
    await page
      .getByLabelText("Address, domain or IP to allow")
      .fill("198.51.100.0/24");
    await page.getByRole("button", { name: "Add" }).first().click();
    const row = page.getByText("198.51.100.0/24", { exact: true });
    await expect.element(row).toBeVisible();
    await page.getByRole("button", { name: "Remove 198.51.100.0/24" }).click();
    await expect.element(row).not.toBeInTheDocument();
    await page.getByRole("button", { name: "Undo" }).click();
    await expect.element(row).toBeVisible();
    expect(api.calls.removed).toEqual([]);
  });

  it("saves a learning step with one patch and keeps the number of samples", async () => {
    const api = fakeApi();
    await render(<Screen email="root@example.test" api={api} />);
    await openTab("Antispam");
    await expect
      .element(page.getByText("Training samples held: 42"))
      .toBeVisible();
    const label = "Good messages needed before training";
    await step(label, "Increase").click();
    await expect
      .element(stepper(label).getByText("210", { exact: true }))
      .toBeVisible();
    await expect.element(page.getByText("Saved.")).toBeVisible();
    expect(api.calls.learningPatches).toEqual([{ minHamSamples: 210 }]);
    expect((await api.getLearning()).minHamSamples).toBe(210);
    await expect
      .element(page.getByText("Training samples held: 42"))
      .toBeVisible();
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

  it("shows the p75 per screen and flags a screen over budget", async () => {
    const api = fakeApi({
      listVitals: async () => [
        {
          screen: "/contacts/:id",
          inp: 120,
          lcp: 2000,
          cls: 0.01,
          samples: 12,
        },
        {
          screen: "/deals/:id",
          inp: 320,
          lcp: 4100,
          cls: 0.2,
          samples: 8,
        },
      ],
    });
    const screen = await render(<Screen email="root@example.test" api={api} />);
    await openTab("Web Vitals");
    await expect.element(screen.getByText("Within budget")).toBeVisible();
    await expect.element(screen.getByText("Over budget")).toBeVisible();
    await expect.element(screen.getByText("320 ms")).toBeVisible();
    await expect.element(screen.getByText("4,1 s")).toBeVisible();
    await expect.element(screen.getByText("/deals/:id")).toBeVisible();
  });

  it("preselects the signed-in user's own account and picks another one in a listbox", async () => {
    await render(<Screen email="root@example.test" api={fakeApi()} />);
    await openTab("Antispam");
    const account = page.getByRole("combobox", {
      name: /Account for sender entries/,
    });
    await expect.element(account).toHaveTextContent("root@example.test");
    await account.click();
    await page.getByRole("option", { name: "a@example.test" }).click();
    await expect.element(account).toHaveTextContent("a@example.test");
  });

  it("carries the focus outline on the field container, not on the control", async () => {
    await render(<Screen email="root@example.test" api={fakeApi()} />);
    await openTab("Antispam");
    const field = page.getByLabelText("Address, domain or IP to allow");
    await expect.element(field).toBeVisible();
    const control = field.element() as HTMLInputElement;
    control.focus();
    const box = control.closest('[data-slot="field"]') as HTMLElement;
    await expect.poll(() => getComputedStyle(box).outlineWidth).toBe("2px");
    expect(getComputedStyle(control).outlineWidth).toBe("0px");
  });
});
