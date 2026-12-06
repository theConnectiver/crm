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
import type { Deal } from "../types";
import { shiftDealIndexes } from "./dealIndex";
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
    afterUndo?: () => Promise<void>,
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
          void undoMade(deps, ref.accountId, made)
            .then(() => afterUndo?.())
            .then(refresh, () => notify(errorKey, { type: "error" }));
      });
      notify(doneKey, { undoable: true });
    } catch {
      notify(errorKey, { type: "error" });
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  };

  /**
   * Creates a deal at the top of `stage` from a mail (name = subject, contact =
   * sender, company by domain), the way the create form does: the new deal gets
   * index 0 and the stage's other deals move down by one. "Annuler"
   * moves them back, so the stage's indexes stay dense from 0.
   */
  const createDeal = (ref: MailRef, stage: string) => {
    // Captured per action, so stacked drops each undo their own shift.
    let shifted: readonly Deal[] = [];
    return run(
      ref,
      "crm.mail_reader.deal_created",
      "crm.mail_reader.deal_error",
      async (message) => {
        const { data: siblings } = await dataProvider.getList<Deal>("deals", {
          // One page holds a whole stage, as on the board.
          pagination: { page: 1, perPage: 1000 },
          sort: { field: "index", order: "ASC" },
          // Archived deals are off the board, so they are never shifted.
          filter: { stage, "archived_at@is": null },
        });
        const made = await createDealFromMail(deps, {
          accountId: ref.accountId,
          message,
          stage,
          index: 0,
          defaultName: translate("crm.mail_reader.deal_default_name"),
        });
        const results = await Promise.allSettled(
          siblings.map((deal) =>
            shiftDealIndexes(dataProvider, queryClient, [deal], 1),
          ),
        );
        const failed = results.some((r) => r.status === "rejected");
        if (failed) {
          // Best effort: put back the siblings that did move, then drop the deal.
          const moved = siblings
            .filter((_, i) => results[i].status === "fulfilled")
            .map((d) => ({ ...d, index: d.index + 1 }));
          await shiftDealIndexes(dataProvider, queryClient, moved, -1).catch(
            () => undefined,
          );
          await undoMade(deps, ref.accountId, made).catch(() => undefined);
          throw new Error("deal shift failed");
        }
        shifted = siblings;
        return made;
      },
      async () => {
        // Move back only the siblings still where this drop left them.
        const current = await Promise.all(
          shifted.map((deal) =>
            dataProvider
              .getOne<Deal>("deals", { id: deal.id })
              .then(({ data }) => data)
              .catch(() => null),
          ),
        );
        const untouched = shifted.flatMap((deal, i) => {
          const now = current[i];
          return now &&
            now.stage === stage &&
            !now.archived_at &&
            now.index === deal.index + 1
            ? [now]
            : [];
        });
        await shiftDealIndexes(dataProvider, queryClient, untouched, -1);
      },
    );
  };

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
export const useStageMailDrop = (stage: string) => {
  const { createDeal } = useMailDeal();
  return dealMailDrop((payload) => {
    const message = payload.messages[0];
    if (!message) return;
    void createDeal(
      { accountId: payload.accountId, messageId: message.id },
      stage,
    );
  });
};
