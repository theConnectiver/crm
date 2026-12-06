import { useQueryClient } from "@tanstack/react-query";
import {
  useAddUndoableMutation,
  useDataProvider,
  useNotify,
  useTranslate,
} from "ra-core";
import { useRef, useState } from "react";
import {
  createMailLinksApi,
  type MailLinksApi,
} from "../mail/links/mailLinksApi";
import {
  createReaderApi,
  type MessageContent,
  type ReaderApi,
} from "../mail/reader/readerApi";
import type { CrmDataProvider } from "../providers/types";
import { dealMailDrop } from "./dealMailDrop";
import {
  createDealFromMail,
  linkMailToDeal,
  undoMade,
  type Made,
} from "./mailDeal";

const defaultReaderApi = createReaderApi();
const defaultLinksApi = createMailLinksApi();

export type MailRef = { accountId: string; messageId: string };

/**
 * The two deal actions made from a mail: create a deal, or link the mail to an
 * existing deal. Each one reads the message (the reader's own query key, so an
 * open message is not fetched twice), toasts with "Annuler" that removes what
 * was made, and ignores a second call while one runs. No confirmation dialog.
 */
export const useMailDeal = ({
  reader = defaultReaderApi,
  links = defaultLinksApi,
}: { reader?: ReaderApi; links?: MailLinksApi } = {}) => {
  const translate = useTranslate();
  const notify = useNotify();
  const dataProvider = useDataProvider<CrmDataProvider>();
  const queryClient = useQueryClient();
  const addUndoable = useAddUndoableMutation();
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);
  const deps = { dataProvider, linksApi: links };

  const refresh = () => {
    for (const key of [
      "deals",
      "deal_notes",
      "contacts",
      "contacts-module",
      "companies",
    ])
      void queryClient.invalidateQueries({ queryKey: [key] });
  };

  const run = async (
    ref: MailRef,
    doneKey: string,
    errorKey: string,
    work: (message: MessageContent) => Promise<Made | null>,
  ) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    try {
      const message = await queryClient.fetchQuery({
        queryKey: ["mail", ref.accountId, "content", ref.messageId, false],
        queryFn: () =>
          reader.getContent(ref.accountId, ref.messageId, {
            showImages: false,
          }),
        staleTime: 60_000,
      });
      const made = await work(message);
      if (!made) {
        notify("crm.mail_reader.deal_already_linked", { type: "info" });
        return;
      }
      refresh();
      addUndoable(({ isUndo }) => {
        if (isUndo)
          void undoMade(deps, ref.accountId, made).then(refresh, () =>
            notify(errorKey, { type: "error" }),
          );
      });
      notify(doneKey, { undoable: true });
    } catch {
      notify(errorKey, { type: "error" });
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  };

  /** Creates a deal at `stage` from a mail (name = subject, contact = sender, company by domain). */
  const createDeal = (ref: MailRef, where: { stage: string; index: number }) =>
    run(
      ref,
      "crm.mail_reader.deal_created",
      "crm.mail_reader.deal_error",
      (message) =>
        createDealFromMail(deps, {
          accountId: ref.accountId,
          message,
          stage: where.stage,
          index: where.index,
          defaultName: translate("crm.mail_reader.deal_default_name"),
        }),
    );

  /** Links a mail to a deal and adds a note on it. */
  const linkToDeal = (ref: MailRef, dealId: number) =>
    run(
      ref,
      "crm.mail_reader.deal_linked",
      "crm.mail_reader.deal_link_error",
      (message) =>
        linkMailToDeal(deps, {
          accountId: ref.accountId,
          message,
          dealId,
          defaultSubject: translate("crm.mail_reader.note_default_subject"),
          noteSuffix: translate("crm.mail_reader.note_from_mail"),
        }),
    );

  return { createDeal, linkToDeal, pending };
};

/** Drop handlers of a deal card: a dropped mail is linked to that deal. `undefined` when the card is not a board card. */
export const useDealMailDrop = (dealId: number | string, enabled: boolean) => {
  const { linkToDeal } = useMailDeal();
  if (!enabled) return undefined;
  return dealMailDrop((payload) => {
    const message = payload.messages[0];
    if (!message || Number.isNaN(Number(dealId))) return;
    void linkToDeal(
      { accountId: payload.accountId, messageId: message.id },
      Number(dealId),
    );
  });
};

/** Drop handlers of a board column: a dropped mail creates a deal at the top of that stage. */
export const useStageMailDrop = (
  stage: string,
  deals: readonly { index: number }[],
) => {
  const { createDeal } = useMailDeal();
  return dealMailDrop((payload) => {
    const message = payload.messages[0];
    if (!message) return;
    // The board lists the lowest index first, so the top is below the lowest.
    const index =
      deals.length === 0 ? 0 : Math.min(...deals.map((d) => d.index)) - 1;
    void createDeal(
      { accountId: payload.accountId, messageId: message.id },
      { stage, index },
    );
  });
};
