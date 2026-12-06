import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { I18nContextProvider } from "ra-core";
import polyglotI18nProvider from "ra-i18n-polyglot";
import { render } from "vitest-browser-react";
import { page, userEvent } from "vitest/browser";
import { vi } from "vitest";
import type {
  AttachmentRef,
  ComposeApi,
  ComposeBody,
  Identity,
} from "../../mail/compose/composeApi";
import { composeFr } from "../../mail/compose/composeMessages";
import hubComposerFr from "../../providers/commons/messages/hub-composer.fr";
import { HubComposer } from "./HubComposer";
import type { ComposeContext, HubSendApi, HubSendBody } from "./hubSendApi";
import { OutboxBubbles } from "./OutboxBubbles";

const i18n = polyglotI18nProvider(
  () => ({
    ra: {} as never,
    crm: { mail_compose: composeFr, hub: hubComposerFr.crm.hub },
  }),
  "fr",
);

const identity: Identity = {
  id: "id1",
  name: "Alice",
  email: "alice@example.test",
  signatureHtml: "<p>Alice<br>COSMO</p>",
};
const limits = {
  attachmentMaxBytes: 25 * 1024 * 1024,
  maxRecipients: 100,
  maxAttachments: 20,
};
const context: ComposeContext = {
  addresses: [
    {
      address: "zoe.work@example.test",
      kind: "Work",
      isPrimary: false,
      lastAt: 2000,
    },
    {
      address: "zoe@example.test",
      kind: "Home",
      isPrimary: true,
      lastAt: 1000,
    },
  ],
  subject: "Re: Devis",
  replyToEmailId: "m1",
};

/** Composer routes kept in memory: what the server would be asked, nothing else. */
function fakes({
  identities = [identity],
  ctx = context,
  send,
}: {
  identities?: Identity[];
  ctx?: ComposeContext;
  send?: HubSendApi["send"];
} = {}) {
  const drafts: ComposeBody[] = [];
  const sent: HubSendBody[] = [];
  const composeApi = {
    identities: async () => ({ identities, limits }),
    saveDraft: async (_a: string, body: ComposeBody) => {
      drafts.push(body);
      return { id: "draft-1" };
    },
    upload: async (_a: string, f: File): Promise<AttachmentRef> => ({
      blobId: `blob-${f.name}`,
      name: f.name,
      type: f.type,
      size: f.size,
    }),
  } as unknown as ComposeApi;
  const api: HubSendApi = {
    composeContext: async () => ctx,
    send:
      send ??
      (async (_id, body) => {
        sent.push(body);
        return { emailId: "e1", replayed: false };
      }),
  };
  return { api, composeApi, drafts, sent };
}

const mount = (f: ReturnType<typeof fakes>, extra: { dropped?: File[] } = {}) =>
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <I18nContextProvider value={i18n}>
        <OutboxBubbles contactId={7} api={f.api} />
        <HubComposer
          accountId="acc-a"
          contactId={7}
          contactName="Zoé Martin"
          api={f.api}
          composeApi={f.composeApi}
          autosaveDelayMs={50}
          {...extra}
        />
      </I18nContextProvider>
    </QueryClientProvider>,
  );

const field = () => page.getByRole("textbox", { name: "Message" });
const sendIcon = () => page.getByRole("button", { name: "Envoyer" });

describe("hub composer", () => {
  it("proposes the last-used address and lets the user pick another of the contact", async () => {
    // AC: the recipient is the last-used address, a chip changes it
    const f = fakes();
    await mount(f);

    await expect
      .element(page.getByText("À zoe.work@example.test"))
      .toBeVisible();
    await page
      .getByRole("combobox", { name: "Destinataire" })
      .selectOptions("zoe@example.test");
    await field().fill("Bonjour");
    await sendIcon().click();

    await expect.poll(() => f.sent).toHaveLength(1);
    expect(f.sent[0]!.addressId).toBe("zoe@example.test");
  });

  it("shows no address choice when the contact has a single address", async () => {
    const f = fakes({
      ctx: { ...context, addresses: [context.addresses[0]!] },
    });
    await mount(f);

    await expect
      .element(page.getByText("À zoe.work@example.test"))
      .toBeVisible();
    await expect
      .element(page.getByRole("combobox", { name: "Destinataire" }))
      .not.toBeInTheDocument();
  });

  it("says so, with no form, when the contact has no address", async () => {
    const f = fakes({ ctx: { ...context, addresses: [] } });
    await mount(f);

    await expect
      .element(page.getByText("Ce contact n'a pas d'adresse e-mail."))
      .toBeVisible();
    await expect.element(field()).not.toBeInTheDocument();
  });

  it("keeps the subject of the thread in an editable chip and sends the edited one", async () => {
    // AC: the subject is kept from the thread as an editable chip
    const f = fakes();
    await mount(f);

    const subject = page.getByRole("textbox", { name: "Objet" });
    await expect.element(subject).toHaveValue("Re: Devis");
    await subject.fill("Autre sujet");
    await field().fill("Bonjour");
    await sendIcon().click();

    await expect.poll(() => f.sent).toHaveLength(1);
    expect(f.sent[0]!.subject).toBe("Autre sujet");
    expect(f.sent[0]!.html).toBe("Bonjour");
    expect(f.sent[0]!.identityId).toBe("id1");
  });

  it("grows the field up to six lines, then scrolls", async () => {
    // AC: field growing to 6 lines
    await mount(fakes());
    await expect.element(field()).toBeVisible();
    const el = field().element() as HTMLTextAreaElement;
    const empty = el.clientHeight;

    await field().fill(
      Array.from({ length: 3 }, (_, i) => `ligne ${i}`).join("\n"),
    );
    const three = el.clientHeight;
    await field().fill(
      Array.from({ length: 20 }, (_, i) => `ligne ${i}`).join("\n"),
    );
    const many = el.clientHeight;

    expect(three).toBeGreaterThan(empty);
    expect(many).toBeGreaterThan(three);
    expect(many).toBeLessThanOrEqual(164);
    expect(el.scrollHeight).toBeGreaterThan(el.clientHeight);
  });

  it("offers the attach, signature and send icons and nothing else", async () => {
    // AC: icons attach, signature and send only
    await mount(fakes());
    await expect.element(field()).toBeVisible();

    const names = await page
      .getByRole("form", { name: "Écrire à Zoé Martin" })
      .getByRole("button")
      .all();
    expect(
      names.map((b) => (b.element() as HTMLElement).getAttribute("aria-label")),
    ).toEqual(["Joindre un fichier", "Insérer la signature", "Envoyer"]);
  });

  it("inserts the signature of the identity once", async () => {
    await mount(fakes());

    await field().fill("Bonjour");
    await page.getByRole("button", { name: "Insérer la signature" }).click();

    await expect.element(field()).toHaveValue("Bonjour\n\nAlice\nCOSMO");
    await expect
      .element(page.getByRole("button", { name: "Insérer la signature" }))
      .toBeDisabled();
  });

  it("saves the draft silently, with no status shown, and names it when sending", async () => {
    // AC: the draft saves silently
    const f = fakes();
    await mount(f);

    await field().fill("Brouillon");
    await expect.poll(() => f.drafts.length).toBeGreaterThan(0);
    expect(f.drafts.at(-1)).toMatchObject({
      to: [{ email: "zoe.work@example.test" }],
      subject: "Re: Devis",
      html: "Brouillon",
    });
    await expect.element(page.getByRole("status")).not.toBeInTheDocument();

    await sendIcon().click();
    await expect.poll(() => f.sent).toHaveLength(1);
    expect(f.sent[0]!.draftId).toBe("draft-1");
  });

  it("shows the bubble at once as sending, then sent, and empties the field", async () => {
    // AC: send shows the bubble at once with a status icon
    let release: () => void = () => {};
    const f = fakes({
      send: () =>
        new Promise((resolve) => {
          release = () => resolve({ emailId: "e1", replayed: false });
        }),
    });
    await mount(f);

    await field().fill("Voici le devis");
    await sendIcon().click();

    const bubble = page
      .getByRole("listitem")
      .filter({ hasText: "Voici le devis" });
    await expect.element(bubble).toBeVisible();
    await expect.element(bubble.getByText("Envoi en cours")).toBeVisible();
    await expect.element(field()).toHaveValue("");
    release();
    await expect.element(bubble.getByText("Envoyé")).toBeVisible();
  });

  it("empties the field and disables the send icon at once, so a second press sends nothing", async () => {
    // AC: the idempotency key prevents double sends
    const f = fakes();
    await mount(f);

    await field().fill("Une fois");
    await sendIcon().click();

    await expect.element(sendIcon()).toBeDisabled();
    await expect.element(page.getByText("Envoyé")).toBeVisible();
    expect(f.sent).toHaveLength(1);
  });

  it("marks a failed send and retries it with the same idempotency key", async () => {
    // AC: échec with a retry icon; the key prevents double sends
    const keys: string[] = [];
    let attempt = 0;
    const f = fakes({
      send: async (_id, body) => {
        keys.push(body.idempotencyKey);
        attempt += 1;
        if (attempt === 1) throw new Error("offline");
        return { emailId: "e1", replayed: false };
      },
    });
    await mount(f);

    await field().fill("Réessayez-moi");
    await sendIcon().click();
    await expect.element(page.getByText("Échec de l'envoi")).toBeVisible();
    await page.getByRole("button", { name: "Réessayer l'envoi" }).click();

    await expect.element(page.getByText("Envoyé")).toBeVisible();
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]);
    expect(keys[0]).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
  });

  it("turns a picked or dropped file into a removable chip that is sent", async () => {
    // AC: a dropped file becomes a chip
    const f = fakes();
    await mount(f, {
      dropped: [new File(["x"], "devis.pdf", { type: "application/pdf" })],
    });

    await expect.element(page.getByText(/devis\.pdf/)).toBeVisible();
    await userEvent.upload(
      page.getByTestId("hub-attachment-input"),
      new File(["y"], "photo.png", { type: "image/png" }),
    );
    await expect.element(page.getByText(/photo\.png/)).toBeVisible();
    await page.getByRole("button", { name: "Retirer photo.png" }).click();
    await field().fill("Voir pièce jointe");
    await sendIcon().click();

    await expect.poll(() => f.sent).toHaveLength(1);
    expect(f.sent[0]!.attachments.map((a) => a.name)).toEqual(["devis.pdf"]);
  });

  it("refuses a file over the limit with the French message and does not upload it", async () => {
    const f = fakes();
    const upload = vi.spyOn(f.composeApi, "upload");
    await mount(f);

    await userEvent.upload(
      page.getByTestId("hub-attachment-input"),
      new File([new Uint8Array(26 * 1024 * 1024)], "gros.bin"),
    );

    await expect
      .element(page.getByRole("alert"))
      .toHaveTextContent(
        "Cette pièce jointe dépasse la taille maximale de 25 Mo.",
      );
    expect(upload).not.toHaveBeenCalled();
  });
});
