import type { CrmDataProvider } from "../providers/types";
import { findContactIdByEmail } from "../contactsModule/contactLookup";
import { splitSenderName } from "../contactsModule/contactName";
import { cleanSubject } from "../hub/cards/appointmentFormat";
import type { MailLinksApi } from "../mail/links/mailLinksApi";
import type { MessageContent } from "../mail/reader/readerApi";

/** The deal title taken from a mail subject, without its Re:/Fwd: prefixes. */
export const dealNameFromSubject = (
  subject: string,
  fallback: string,
): string => cleanSubject(subject) || fallback;

/** Free mail hosts: a sender on one of them says nothing about a company. */
const PUBLIC_MAIL_HOSTS: ReadonlySet<string> = new Set([
  "gmail.com",
  "googlemail.com",
  "outlook.com",
  "hotmail.com",
  "hotmail.fr",
  "live.com",
  "yahoo.com",
  "yahoo.fr",
  "icloud.com",
  "me.com",
  "orange.fr",
  "free.fr",
  "sfr.fr",
  "wanadoo.fr",
  "laposte.net",
  "proton.me",
  "protonmail.com",
]);

/** The web domain of a sender address, or null for a free mail host or a malformed address. */
export const senderHost = (email: string): string | null => {
  const at = email.lastIndexOf("@");
  if (at < 1) return null;
  const host = email
    .slice(at + 1)
    .trim()
    .toLowerCase();
  if (!/^[a-z0-9.-]+$/.test(host) || !host.includes(".")) return null;
  return PUBLIC_MAIL_HOSTS.has(host) ? null : host;
};

const withoutWww = (host: string) => host.replace(/^www\./, "");

/** True when a company web site is on this host (a leading `www.` and the scheme do not matter). */
export const websiteMatchesHost = (
  website: string | null | undefined,
  host: string,
): boolean => {
  if (!website) return false;
  try {
    const url = new URL(
      /^[a-z][a-z0-9+.-]*:\/\//i.test(website) ? website : `https://${website}`,
    );
    return withoutWww(url.hostname.toLowerCase()) === withoutWww(host);
  } catch {
    return false;
  }
};

/** The id of the company whose web site is on this host, or null. */
export const findCompanyIdByHost = async (
  dataProvider: Pick<CrmDataProvider, "getList">,
  host: string,
): Promise<number | null> => {
  const { data } = await dataProvider.getList<{
    id: number;
    website?: string | null;
  }>("companies", {
    pagination: { page: 1, perPage: 25 },
    sort: { field: "id", order: "ASC" },
    filter: { "website@ilike": `*${host}*` },
  });
  return data.find((c) => websiteMatchesHost(c.website, host))?.id ?? null;
};

export type MailDealDeps = {
  dataProvider: CrmDataProvider;
  linksApi: MailLinksApi;
};

/** What one action made, so "Annuler" removes exactly that. */
export type Made = {
  contactId?: number;
  dealId?: number;
  noteId?: number;
  linkId?: number;
};

/** Removes what an action made: the link, the note, the deal, then a card made by the action when nothing else uses it. */
export async function undoMade(
  { dataProvider, linksApi }: MailDealDeps,
  accountId: string,
  made: Made,
): Promise<void> {
  if (made.linkId !== undefined) await linksApi.remove(accountId, made.linkId);
  if (made.noteId !== undefined)
    await dataProvider.delete("deal_notes", { id: made.noteId });
  if (made.dealId !== undefined && made.noteId === undefined)
    await dataProvider.delete("deals", { id: made.dealId });
  if (made.contactId !== undefined)
    await dataProvider.deleteContactIfUnused(made.contactId);
}

/** Undoes a partial result after `cause`; a failed rollback is thrown, keeping `cause`. */
async function rollback(
  deps: MailDealDeps,
  accountId: string,
  made: Made,
  cause: unknown,
): Promise<void> {
  try {
    await undoMade(deps, accountId, made);
  } catch {
    throw new Error("Rollback failed after an error", { cause });
  }
}

/**
 * Creates a deal from a mail: name = the chosen title or the cleaned subject,
 * contact = the sender (a card is made first when none holds the address, unless
 * asked otherwise), company = the one whose web site is on the sender's domain,
 * and a stored link between the mail and the deal.
 * On a failure the partial result is removed and the error is thrown.
 */
export async function createDealFromMail(
  deps: MailDealDeps,
  input: {
    accountId: string;
    message: MessageContent;
    stage: string;
    index: number;
    defaultName: string;
    /** Title chosen in the dialog; the cleaned subject when absent. */
    name?: string;
    /** False when the user declined to make a card for an unknown sender. */
    createContact?: boolean;
  },
): Promise<Made> {
  const { dataProvider, linksApi } = deps;
  const { accountId, message } = input;
  const sender = message.from[0];
  const createContact = input.createContact ?? true;
  const made: Made = {};
  try {
    let contactId: number | null = null;
    let companyId: number | null = null;
    if (sender) {
      if (createContact) {
        contactId = await findContactIdByEmail(dataProvider, sender.email);
        if (contactId === null) {
          const { data } = await dataProvider.create("contacts", {
            data: {
              ...splitSenderName(sender),
              email_jsonb: [{ email: sender.email, type: "Work" }],
              phone_jsonb: [],
            },
          });
          contactId = data.id as number;
          made.contactId = contactId;
        }
      }
      const host = senderHost(sender.email);
      if (host) companyId = await findCompanyIdByHost(dataProvider, host);
    }
    const { data: deal } = await dataProvider.create("deals", {
      data: {
        name:
          input.name?.trim() ||
          dealNameFromSubject(message.subject, input.defaultName),
        ...(companyId === null ? {} : { company_id: companyId }),
        contact_ids: contactId === null ? [] : [contactId],
        categories: [],
        stage: input.stage,
        index: input.index,
        amount: 0,
      },
    });
    made.dealId = deal.id as number;
    const link = await linksApi.create(accountId, {
      messageId: message.id,
      threadId: message.threadId,
      entityType: "deal",
      entityId: made.dealId,
    });
    made.linkId = link.id;
    return made;
  } catch (error) {
    await rollback(deps, accountId, made, error);
    throw error;
  }
}

/**
 * Links a mail to an existing deal: a stored link plus a note on the deal that
 * holds the subject, the date and the sender (never the body). Returns null
 * when this mail is already linked to this deal (nothing is made then).
 */
export async function linkMailToDeal(
  deps: MailDealDeps,
  input: {
    accountId: string;
    message: MessageContent;
    dealId: number;
    defaultSubject: string;
    noteSuffix: string;
  },
): Promise<Made | null> {
  const { dataProvider, linksApi } = deps;
  const { accountId, message, dealId } = input;
  const existing = await linksApi.forEntity(accountId, "deal", dealId);
  if (existing.some((link) => link.message_id === message.id)) return null;
  const made: Made = {};
  try {
    const sender = message.from[0];
    const subject = message.subject.trim() || input.defaultSubject;
    const when = (message.receivedAt ?? new Date().toISOString()).slice(0, 10);
    const who = !sender
      ? ""
      : sender.name?.trim()
        ? `${sender.name.trim()} <${sender.email}>`
        : sender.email;
    const { data: note } = await dataProvider.create("deal_notes", {
      data: {
        deal_id: dealId,
        text: `**${subject}**\n\n${when}${who ? ` - ${who}` : ""}\n\n_${input.noteSuffix}_`,
        date: new Date().toISOString(),
      },
    });
    made.noteId = note.id as number;
    const link = await linksApi.create(accountId, {
      messageId: message.id,
      threadId: message.threadId,
      entityType: "deal",
      entityId: dealId,
    });
    made.linkId = link.id;
    return made;
  } catch (error) {
    await rollback(deps, accountId, made, error);
    throw error;
  }
}
