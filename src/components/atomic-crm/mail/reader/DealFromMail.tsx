import { useState } from "react";
import { useTranslate } from "ra-core";
import { IconAction } from "../../misc/IconAction";
import { useDealStages } from "../../deals/useDealPipeline";
import { MailDealDialog } from "../../deals/MailDealDialog";
import { useMailDealShortcut } from "../../deals/useMailDeal";
import type { MailLinksApi } from "../links/mailLinksApi";
import { paneControlFocus } from "../paneFocus";
import type { ReaderApi } from "./readerApi";

/**
 * The "create a deal" action of the reader: a dialog whose title starts as the
 * cleaned subject, so the deal is made in two clicks (or with D). The deal
 * lands in the Qualification stage when the pipeline defines it, otherwise in
 * the first stage, with a card for an unknown sender and a stored mail link.
 */
export const DealFromMail = ({
  accountId,
  messageId,
  api,
  linksApi,
  shortcut = true,
}: {
  accountId: string;
  messageId: string;
  api?: ReaderApi;
  linksApi?: MailLinksApi;
  /** False when another message of the thread owns the D key. */
  shortcut?: boolean;
}) => {
  const translate = useTranslate();
  const { stages, isPending } = useDealStages();
  const [open, setOpen] = useState(false);
  const target =
    stages.find((stage) => stage.value === "qualification") ?? stages[0];
  const available = !isPending && !!target;

  useMailDealShortcut(shortcut && available && !open, () => setOpen(true));

  return (
    <>
      <IconAction
        action="dealFromMail"
        label={translate("crm.mail_reader.create_deal")}
        disabled={!available}
        className={paneControlFocus}
        onClick={() => available && setOpen(true)}
      />
      {target && (
        <MailDealDialog
          open={open}
          onOpenChange={setOpen}
          dealRef={{ accountId, messageId }}
          stage={target.value}
          reader={api}
          links={linksApi}
        />
      )}
    </>
  );
};
