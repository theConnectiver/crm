import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { HttpError, I18nContextProvider } from "ra-core";
import polyglotI18nProvider from "ra-i18n-polyglot";
import { MemoryRouter, useLocation } from "react-router";
import { render } from "vitest-browser-react";
import { page, userEvent } from "vitest/browser";
import { vi } from "vitest";
import type {
  AttachmentRef,
  ComposeApi,
  ComposeBody,
  DraftView,
  Identity,
  Prefill,
} from "./composeApi";
import { ComposeHost } from "./ComposeHost";
import { parseComposeParam } from "./composeParam";
import { Composer, type ComposeStart } from "./Composer";
import { composeFr } from "./composeMessages";

const i18n = polyglotI18nProvider(
  () => ({ ra: {} as never, crm: { mail_compose: composeFr } }),
  "fr",
);

const identities: Identity[] = [
  { id: "id1", name: "Alice", email: "alice@example.test", signatureHtml: "" },
  {
    id: "id2",
    name: "Ventes",
    email: "ventes@example.test",
    signatureHtml: "",
  },
];
const limits = {
  attachmentMaxBytes: 25 * 1024 * 1024,
  maxRecipients: 100,
  maxAttachments: 20,
};

/** A composer API that keeps drafts in memory, like the mailbox would. */
function fakeApi(overrides: Partial<ComposeApi> = {}) {
  const drafts = new Map<string, DraftView>();
  const sends: ComposeBody[] = [];
  let next = 1;
  const api: ComposeApi = {
    identities: async () => ({ identities, limits }),
    suggest: vi.fn(async (_account: string, q: string) =>
      q.toLowerCase().startsWith("mar")
        ? [
            { contactId: 1, name: "Marie Martin", email: "marie@acme.test" },
            { contactId: 2, email: "marc@acme.test" },
          ]
        : [],
    ),
    replyPrefill: async (_a, _id, mode): Promise<Prefill> => ({
      mode,
      identityId: "id2",
      to:
        mode === "forward" ? [] : [{ name: "Zoé", email: "zoe@example.test" }],
      cc: [],
      subject: mode === "forward" ? "Tr: Devis" : "Re: Devis",
      quoteHtml: "<p>Bonjour, voici le devis.</p>",
      quoteAuthor: "Zoé",
      quoteDate: "2026-11-20T10:00:00Z",
      attachments: [],
    }),
    readDraft: async (_a, id) => {
      const draft = drafts.get(id);
      if (!draft) throw new HttpError("Not found.", 404);
      return draft;
    },
    saveDraft: async (_a, body) => {
      const id = body.draftId ?? `draft${next++}`;
      drafts.set(id, { ...body, id, bcc: body.bcc });
      return { id };
    },
    send: async (_a, body) => {
      sends.push(body);
      return { id: "sent1", submissionId: "s1" };
    },
    upload: async (_a, file): Promise<AttachmentRef> => ({
      blobId: `blob-${file.name}`,
      name: file.name,
      type: file.type,
      size: file.size,
    }),
    ...overrides,
  };
  return { api, drafts, sends };
}

const wrap = (children: React.ReactNode, path = "/mail") => (
  <QueryClientProvider
    client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
  >
    <I18nContextProvider value={i18n}>
      <MemoryRouter initialEntries={[path]}>{children}</MemoryRouter>
    </I18nContextProvider>
  </QueryClientProvider>
);

const open = (api: ComposeApi, start: ComposeStart = { kind: "new" }) =>
  render(
    wrap(
      <Composer
        accountId="acc-a"
        start={start}
        api={api}
        autosaveDelayMs={50}
        onClose={() => {}}
      />,
    ),
  );

const recipients = () => page.getByRole("combobox", { name: "À" });
const bodyBox = () => page.getByRole("textbox", { name: "Message" });

describe("composer", () => {
  it("sends from the identity picked in the list, with no free sender field", async () => {
    const { api, sends } = fakeApi();
    await open(api);

    await page.getByRole("combobox", { name: "De" }).click();
    await page
      .getByRole("option", { name: "Ventes <ventes@example.test>" })
      .click();
    await recipients().fill("bob@example.test");
    await userEvent.keyboard("{Enter}");
    await page.getByRole("textbox", { name: "Objet" }).fill("Bonjour");
    await bodyBox().click();
    await userEvent.keyboard("Un mot");
    await page.getByRole("button", { name: "Envoyer" }).click();

    await expect.element(page.getByText("Message envoyé.")).toBeVisible();
    expect(sends).toHaveLength(1);
    expect(sends[0]).toMatchObject({
      identityId: "id2",
      to: [{ email: "bob@example.test" }],
      subject: "Bonjour",
    });
    expect(sends[0]!.html).toContain("Un mot");
    expect(Object.keys(sends[0]!)).not.toContain("from");
  });

  it("shows the sender as text when the mailbox has a single identity", async () => {
    const { api } = fakeApi({
      identities: async () => ({ identities: identities.slice(0, 1), limits }),
    });
    await open(api);

    await expect.element(page.getByText(/alice@example\.test/)).toBeVisible();
    await expect
      .element(page.getByRole("combobox", { name: "De" }))
      .not.toBeInTheDocument();
  });

  it("explains in French when the server refuses the sender", async () => {
    const { api } = fakeApi({
      send: async () => {
        throw new HttpError("You cannot send from this address.", 403);
      },
    });
    await open(api);
    await recipients().fill("bob@example.test");
    await userEvent.keyboard("{Enter}");
    await page.getByRole("button", { name: "Envoyer" }).click();

    await expect
      .element(page.getByRole("alert"))
      .toHaveTextContent("Vous ne pouvez pas envoyer depuis cette adresse.");
  });
});

describe("recipient suggestions", () => {
  it("proposes nothing under three letters, then the matching contacts, and adds the one picked", async () => {
    const { api } = fakeApi();
    await open(api);

    await recipients().fill("ma");
    await new Promise((resolve) => setTimeout(resolve, 400));
    await expect.element(page.getByRole("listbox")).not.toBeInTheDocument();
    expect(api.suggest).not.toHaveBeenCalled();

    await recipients().fill("mar");
    await expect
      .element(
        page.getByRole("option", { name: "Marie Martin <marie@acme.test>" }),
      )
      .toBeVisible();
    await page
      .getByRole("option", { name: "Marie Martin <marie@acme.test>" })
      .click();

    await expect
      .element(page.getByRole("button", { name: "Retirer marie@acme.test" }))
      .toBeVisible();
    await expect.element(page.getByRole("listbox")).not.toBeInTheDocument();
  });

  it("picks a suggestion with the keyboard", async () => {
    const { api } = fakeApi();
    await open(api);

    await recipients().fill("mar");
    await expect.element(page.getByRole("listbox")).toBeVisible();
    await userEvent.keyboard("{ArrowDown}{ArrowDown}{Enter}");

    await expect
      .element(page.getByRole("button", { name: "Retirer marc@acme.test" }))
      .toBeVisible();
  });

  it("closes only the suggestions on Escape, and the composer on the next one", async () => {
    const { api } = fakeApi();
    const onClose = vi.fn();
    await render(
      wrap(
        <Composer
          accountId="acc-a"
          start={{ kind: "new" }}
          api={api}
          autosaveDelayMs={50}
          onClose={onClose}
        />,
      ),
    );

    await recipients().fill("mar");
    await expect.element(page.getByRole("listbox")).toBeVisible();
    await userEvent.keyboard("{Escape}");

    await expect.element(page.getByRole("listbox")).not.toBeInTheDocument();
    await expect.element(recipients()).toBeVisible();
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(onClose).not.toHaveBeenCalled();

    await userEvent.keyboard("{Escape}");
    await expect.poll(() => onClose.mock.calls.length).toBe(1);
  });

  it("refuses text that is not an address, and says so", async () => {
    const { api } = fakeApi();
    await open(api);

    await recipients().fill("not an address");
    await userEvent.keyboard("{Enter}");

    await expect
      .element(page.getByRole("alert"))
      .toHaveTextContent("« not an address » n'est pas une adresse valide.");
  });

  it("refuses an address the server would refuse, inline, and does not add it", async () => {
    const { api } = fakeApi();
    await open(api);

    await recipients().fill("ann..lee@acme.test");
    await userEvent.keyboard("{Enter}");

    await expect
      .element(page.getByRole("alert"))
      .toHaveTextContent(
        "« ann..lee@acme.test » n'est pas une adresse valide.",
      );
    await expect
      .element(page.getByRole("button", { name: "Retirer ann..lee@acme.test" }))
      .not.toBeInTheDocument();
  });
});

describe("reply and forward", () => {
  it("fills the recipient, the Re: subject and the quote of a reply", async () => {
    const { api, sends } = fakeApi();
    await open(api, { kind: "reply", emailId: "m1", mode: "reply" });

    await expect
      .element(page.getByRole("button", { name: "Retirer zoe@example.test" }))
      .toBeVisible();
    await expect
      .element(page.getByRole("textbox", { name: "Objet" }))
      .toHaveValue("Re: Devis");
    await expect
      .poll(() => bodyBox().element().textContent)
      .toMatch(/Zoé a écrit :/);
    await expect
      .poll(() => bodyBox().element().textContent)
      .toMatch(/Bonjour, voici le devis\./);

    await page.getByRole("button", { name: "Envoyer" }).click();
    await expect.element(page.getByText("Message envoyé.")).toBeVisible();
    expect(sends[0]).toMatchObject({ identityId: "id2" });
    // The strict server schema refuses any other key than emailId and mode.
    expect(sends[0]?.reply).toEqual({ emailId: "m1", mode: "reply" });
  });

  it("opens a forward with the Tr: subject and no recipient", async () => {
    const { api } = fakeApi();
    await open(api, { kind: "reply", emailId: "m1", mode: "forward" });

    await expect
      .element(page.getByRole("textbox", { name: "Objet" }))
      .toHaveValue("Tr: Devis");
    await expect
      .poll(() => bodyBox().element().textContent)
      .toMatch(/Message transféré/);
  });
});

describe("attachments", () => {
  const file = (name: string, bytes: number) =>
    new File([new Uint8Array(bytes)], name, {
      type: "application/octet-stream",
    });

  it("accepts a 5 MB file and lists it", async () => {
    const { api, sends } = fakeApi();
    await open(api);

    await userEvent.upload(
      page.getByTestId("attachment-input"),
      file("rapport.bin", 5 * 1024 * 1024),
    );

    await expect.element(page.getByText(/rapport\.bin/)).toBeVisible();
    await expect.element(page.getByText("(5.0 Mo)")).toBeVisible();
    await recipients().fill("bob@example.test");
    await userEvent.keyboard("{Enter}");
    await page.getByRole("button", { name: "Envoyer" }).click();
    await expect.element(page.getByText("Message envoyé.")).toBeVisible();
    expect(sends[0]!.attachments).toEqual([
      {
        blobId: "blob-rapport.bin",
        name: "rapport.bin",
        type: "application/octet-stream",
        size: 5 * 1024 * 1024,
      },
    ]);
  });

  it("shows the size of a file under 1 MB in kilobytes", async () => {
    const { api } = fakeApi();
    await open(api);

    await userEvent.upload(
      page.getByTestId("attachment-input"),
      file("note.txt", 300 * 1024),
    );

    await expect.element(page.getByText(/note\.txt/)).toBeVisible();
    await expect.element(page.getByText("(300 Ko)")).toBeVisible();
  });

  it("refuses a file over the limit with a clear message, without uploading it", async () => {
    const upload = vi.fn();
    const { api } = fakeApi({ upload });
    await open(api);

    await userEvent.upload(
      page.getByTestId("attachment-input"),
      file("énorme.bin", 25 * 1024 * 1024 + 1),
    );

    await expect
      .element(page.getByRole("alert"))
      .toHaveTextContent(
        "Cette pièce jointe dépasse la taille maximale de 25 Mo.",
      );
    expect(upload).not.toHaveBeenCalled();
  });

  it("shows the same message when the server is the one that refuses", async () => {
    const { api } = fakeApi({
      upload: async () => {
        throw new HttpError("Attachment larger than 25 MB.", 413);
      },
    });
    await open(api);

    await userEvent.upload(
      page.getByTestId("attachment-input"),
      file("limite.bin", 1024),
    );

    await expect
      .element(page.getByRole("alert"))
      .toHaveTextContent(
        "Cette pièce jointe dépasse la taille maximale de 25 Mo.",
      );
  });
});

describe("draft", () => {
  const Where = () => <p data-testid="where">{useLocation().search}</p>;

  it("survives a reload: the address names the saved draft, and reopening it restores the message", async () => {
    const { api, drafts } = fakeApi();
    const first = await render(
      wrap(
        <>
          <ComposeHost accountId="acc-a" api={api} autosaveDelayMs={50} />
          <Where />
        </>,
        "/mail?compose=new",
      ),
    );
    await page.getByRole("textbox", { name: "Objet" }).fill("Travail en cours");
    await recipients().fill("bob@example.test");
    await userEvent.keyboard("{Enter}");
    // The first autosave (subject only) may land before the recipient is typed:
    // wait for the save that holds both before reloading.
    await vi.waitFor(() =>
      expect(drafts.get("draft1")?.to.map((r) => r.email)).toEqual([
        "bob@example.test",
      ]),
    );
    await expect.element(page.getByText("Brouillon enregistré")).toBeVisible();
    // The status shows a render before the address is written: wait for the address.
    await expect
      .element(page.getByTestId("where"))
      .toHaveTextContent("?compose=draft%3Adraft1");
    const search = (await page.getByTestId("where").element()).textContent!;
    expect(decodeURIComponent(search)).toBe("?compose=draft:draft1");
    await first.unmount();

    // A reload is a new page on the address the first one left.
    await render(
      wrap(
        <ComposeHost accountId="acc-a" api={api} autosaveDelayMs={50} />,
        `/mail${search}`,
      ),
    );
    await expect
      .element(page.getByRole("textbox", { name: "Objet" }))
      .toHaveValue("Travail en cours");
    await expect
      .element(page.getByRole("button", { name: "Retirer bob@example.test" }))
      .toBeVisible();
  });

  it("saves a new version of the same draft instead of a second one", async () => {
    const { api, drafts } = fakeApi();
    await open(api);

    await page.getByRole("textbox", { name: "Objet" }).fill("v1");
    await expect.element(page.getByText("Brouillon enregistré")).toBeVisible();
    await page.getByRole("textbox", { name: "Objet" }).fill("v2");
    await vi.waitFor(() => expect(drafts.get("draft1")?.subject).toBe("v2"));

    expect([...drafts.keys()]).toEqual(["draft1"]);
  });

  it("does not save an empty message, and a reply that was only opened", async () => {
    const saveDraft = vi.fn(async () => ({ id: "d" }));
    const { api } = fakeApi({ saveDraft });
    await open(api, { kind: "reply", emailId: "m1", mode: "reply" });

    await expect
      .element(page.getByRole("textbox", { name: "Objet" }))
      .toHaveValue("Re: Devis");
    await new Promise((resolve) => setTimeout(resolve, 400));

    expect(saveDraft).not.toHaveBeenCalled();
  });

  it("says when the draft could not be saved", async () => {
    const { api } = fakeApi({
      saveDraft: async () => {
        throw new HttpError("boom", 502);
      },
    });
    await open(api);
    await page.getByRole("textbox", { name: "Objet" }).fill("x");

    await expect
      .element(page.getByText("Brouillon non enregistré"))
      .toBeVisible();
  });
});

describe("address parameter", () => {
  it("reads new, draft and reply, and nothing else", () => {
    expect(parseComposeParam("new")).toEqual({ kind: "new" });
    expect(parseComposeParam("draft:abc-1")).toEqual({
      kind: "draft",
      id: "abc-1",
    });
    expect(parseComposeParam("reply:replyAll:m_2")).toEqual({
      kind: "reply",
      mode: "replyAll",
      emailId: "m_2",
    });
    for (const bad of [
      null,
      "",
      "draft:",
      "reply:shout:m1",
      "draft:a/b",
      "x",
    ]) {
      expect(parseComposeParam(bad), String(bad)).toBeNull();
    }
  });
});

describe("recipient and attachment chips", () => {
  it("turns an address into a chip on a separator, a space and on leaving the field", async () => {
    const { api } = fakeApi();
    await open(api);

    await recipients().fill("a@example.test");
    await userEvent.keyboard(",");
    await recipients().fill("b@example.test");
    await userEvent.keyboard(" ");
    await recipients().fill("c@example.test");
    await userEvent.click(page.getByRole("textbox", { name: "Objet" }));

    for (const address of ["a", "b", "c"]) {
      await expect
        .element(
          page.getByRole("button", { name: `Retirer ${address}@example.test` }),
        )
        .toBeVisible();
    }
  });

  it("removes a chip with its icon", async () => {
    const { api } = fakeApi();
    await open(api);
    await recipients().fill("a@example.test");
    await userEvent.keyboard("{Enter}");

    await page.getByRole("button", { name: "Retirer a@example.test" }).click();

    await expect
      .element(page.getByRole("button", { name: "Retirer a@example.test" }))
      .not.toBeInTheDocument();
  });

  it("marks an invalid address as a chip that can be removed and is not sent", async () => {
    const { api, sends } = fakeApi();
    await open(api);
    await recipients().fill("bob@example.test");
    await userEvent.keyboard("{Enter}");
    await recipients().fill("oops");
    await userEvent.keyboard(";");

    const chip = page.getByText("oops");
    await expect.element(chip).toBeVisible();
    await expect
      .element(
        page.getByRole("button", { name: "Retirer l'adresse invalide oops" }),
      )
      .toBeVisible();
    await page.getByRole("button", { name: "Envoyer" }).click();
    await expect.poll(() => sends.length).toBe(1);
    expect(sends[0]!.to).toEqual([{ email: "bob@example.test" }]);
  });

  it("removes an invalid address chip with its icon", async () => {
    const { api } = fakeApi();
    await open(api);
    await recipients().fill("oops");
    await userEvent.keyboard(";");
    const chip = page.getByText("oops");
    await expect.element(chip).toBeVisible();

    await page
      .getByRole("button", { name: "Retirer l'adresse invalide oops" })
      .click();

    await expect.element(chip).not.toBeInTheDocument();
  });

  it("shows and hides Cc and Cci with labelled toggles", async () => {
    const { api } = fakeApi();
    await open(api);
    const cc = page.getByRole("button", { name: "Afficher le champ Cc" });
    await expect
      .element(page.getByRole("combobox", { name: "Cc" }))
      .not.toBeInTheDocument();

    await cc.click();
    await expect
      .element(page.getByRole("combobox", { name: "Cc" }))
      .toBeVisible();
    await page.getByRole("button", { name: "Afficher le champ Cci" }).click();
    await expect
      .element(page.getByRole("combobox", { name: "Cci" }))
      .toBeVisible();

    await expect.element(cc).toHaveAttribute("aria-pressed", "true");
    await cc.click();
    await expect
      .element(page.getByRole("combobox", { name: "Cc" }))
      .not.toBeInTheDocument();
    await expect.element(cc).toHaveAttribute("aria-pressed", "false");
  });

  it("keeps the Cc toggle disabled, with the reason, while the field holds recipients", async () => {
    const { api } = fakeApi();
    await open(api);
    const cc = page.getByRole("button", { name: "Afficher le champ Cc" });
    await cc.click();
    await page.getByRole("combobox", { name: "Cc" }).fill("c@example.test");
    await userEvent.keyboard("{Enter}");

    await expect.element(cc).toBeDisabled();
    await expect
      .element(
        page.getByTitle("Retirez les destinataires Cc pour masquer le champ"),
      )
      .toBeInTheDocument();
  });

  it("keeps a two-word name search in the field and still asks for suggestions", async () => {
    const { api } = fakeApi();
    await open(api);

    await recipients().fill("Mar");
    await userEvent.keyboard(" Martin");

    await expect.element(recipients()).toHaveValue("Mar Martin");
    await expect
      .element(page.getByRole("button", { name: /^Retirer/ }))
      .not.toBeInTheDocument();
    await expect
      .poll(() => vi.mocked(api.suggest).mock.calls.at(-1)?.[1])
      .toBe("Mar Martin");
  });

  it("removes the last chip with Backspace on an empty field, invalid ones first", async () => {
    const { api, sends } = fakeApi();
    await open(api);
    await recipients().fill("a@example.test");
    await userEvent.keyboard("{Enter}");
    await recipients().fill("oops");
    await userEvent.keyboard(";");

    await userEvent.keyboard("{Backspace}");
    await expect.element(page.getByText("oops")).not.toBeInTheDocument();
    await expect
      .element(page.getByRole("button", { name: "Retirer a@example.test" }))
      .toBeVisible();

    await userEvent.keyboard("{Backspace}");
    await expect
      .element(page.getByRole("button", { name: "Retirer a@example.test" }))
      .not.toBeInTheDocument();
    expect(sends).toHaveLength(0);
  });

  it("splits a pasted list into one chip per address", async () => {
    const { api } = fakeApi();
    await open(api);

    await recipients().fill("a@example.test; d@example.test");

    for (const address of ["a", "d"]) {
      await expect
        .element(
          page.getByRole("button", { name: `Retirer ${address}@example.test` }),
        )
        .toBeVisible();
    }
  });

  it("gives one chip per part of a mixed pasted list and never sends the invalid one", async () => {
    const { api, sends } = fakeApi();
    await open(api);

    await recipients().fill("a@example.test; oops");

    await expect
      .element(page.getByRole("button", { name: "Retirer a@example.test" }))
      .toBeVisible();
    await expect
      .element(
        page.getByRole("button", { name: "Retirer l'adresse invalide oops" }),
      )
      .toBeVisible();
    await page.getByRole("button", { name: "Envoyer" }).click();
    await expect.poll(() => sends.length).toBe(1);
    expect(sends[0]!.to).toEqual([{ email: "a@example.test" }]);
  });

  it("adds a removable chip for a file dropped on the attachment zone", async () => {
    const { api } = fakeApi();
    await open(api);
    const data = new DataTransfer();
    data.items.add(new File(["x"], "devis.pdf", { type: "application/pdf" }));

    await expect.element(page.getByTestId("attachment-drop")).toBeVisible();
    page
      .getByTestId("attachment-drop")
      .element()
      .dispatchEvent(
        new DragEvent("drop", {
          dataTransfer: data,
          bubbles: true,
          cancelable: true,
        }),
      );

    await expect.element(page.getByText(/devis\.pdf/)).toBeVisible();
    await page.getByRole("button", { name: "Retirer devis.pdf" }).click();
    await expect.element(page.getByText(/devis\.pdf/)).not.toBeInTheDocument();
  });
});
