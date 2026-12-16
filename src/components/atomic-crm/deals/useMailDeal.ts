import { useQueryClient } from "@tanstack/react-query";
import {
  useAddUndoableMutation,
  useDataProvider,
  useNotify,
  useTranslate,
} from "ra-core";
import { useEffect, useRef, useState } from "react";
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
import {
  compactStageIndexes,
  enqueueStageTask,
  shiftDealIndexes,
} from "./dealIndex";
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
 * was made, and ignores a second call while one runs.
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
    undoErrorKey: string,
    work: (message: MessageContent) => Promise<Made | null>,
    stage?: string,
    notifyError = true,
  ): Promise<boolean> => {
    if (inFlight.current) return false;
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
        return true;
      }
      refresh();
      addUndoable(({ isUndo }) => {
        if (isUndo)
          void (
            stage
              ? // Serialized with the other index changes of the stage.
                enqueueStageTask(stage, async () => {
                  await undoMade(deps, ref.accountId, made);
                  await compactStageIndexes(dataProvider, queryClient, stage);
                })
              : undoMade(deps, ref.accountId, made)
          )
            .catch(() => notify(undoErrorKey, { type: "error" }))
            // Refresh either way, so no ghost card stays after a failure.
            .finally(refresh);
      });
      notify(doneKey, { undoable: true });
      return true;
    } catch {
      if (notifyError) notify(errorKey, { type: "error" });
      // A failed rollback can leave an orphan card: show what the server has.
      refresh();
      return false;
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  };

  /**
   * Creates a deal at the top of `stage` from a mail (name = the chosen title or
   * the cleaned subject, contact = sender, company by domain), the way the
   * create form does: the new deal gets index 0 and the stage's other deals move
   * down by one. "Annuler" deletes the deal and compacts the stage, so its
   * indexes stay dense from 0. Resolves false when the creation failed.
   */
  const createDeal = (
    ref: MailRef,
    stage: string,
    options: {
      name?: string;
      createContact?: boolean;
      /** The dialog shows the failure itself; callers outside keep the toast. */
      notifyError?: boolean;
    } = {},
  ) =>
    run(
      ref,
      "crm.mail_reader.deal_created",
      "crm.mail_reader.deal_error",
      "crm.mail_reader.deal_undo_error",
      (message) =>
        enqueueStageTask(stage, async () => {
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
            name: options.name,
            createContact: options.createContact,
          });
          try {
            await shiftDealIndexes(dataProvider, queryClient, siblings, 1);
          } catch (error) {
            // Drop the new deal and close whatever gap the shift left.
            let rollbackError: unknown;
            try {
              await undoMade(deps, ref.accountId, made);
            } catch (e) {
              rollbackError = e;
            }
            try {
              await compactStageIndexes(dataProvider, queryClient, stage);
            } catch (e) {
              rollbackError ??= e;
            }
            throw rollbackError
              ? new Error("Rollback of the new deal failed", { cause: error })
              : error;
          }
          return made;
        }),
      // Compaction (not a shift back) so stacked drops can be undone in any order.
      stage,
      options.notifyError ?? true,
    );

  /** Links a mail to a deal and adds a note on it. */
  const linkToDeal = (ref: MailRef, dealId: number) =>
    run(
      ref,
      "crm.mail_reader.deal_linked",
      "crm.mail_reader.deal_link_error",
      "crm.mail_reader.deal_undo_error",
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

/** Calls `onTrigger` when D is pressed outside a field, so the reader can open the deal dialog with one key. */
export const useMailDealShortcut = (
  enabled: boolean,
  onTrigger: () => void,
) => {
  const trigger = useRef(onTrigger);
  useEffect(() => {
    trigger.current = onTrigger;
  }, [onTrigger]);
  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.keyCode === 229 ||
        event.repeat ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        event.shiftKey ||
        event.key.toLowerCase() !== "d"
      )
        return;
      // Another dialog is open: D belongs to it, not to the reader behind.
      if (document.querySelector("[role='dialog']")) return;
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          target.closest(
            "input, textarea, select, [contenteditable='true'], [role='textbox']",
          ))
      )
        return;
      event.preventDefault();
      trigger.current();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [enabled]);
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
