import { useTranslate } from "ra-core";
import { IconAction } from "../../misc/IconAction";
import { useDealStages } from "../../deals/useDealPipeline";
import { useMailDeal } from "../../deals/useMailDeal";
import type { MailLinksApi } from "../links/mailLinksApi";
import { paneControlFocus } from "../paneFocus";
import type { ReaderApi } from "./readerApi";

/**
 * One icon: a deal from the open mail, in the first stage of the pipeline.
 * Name = subject, contact = sender (a card is made first when none holds the
 * address), company = the one whose web site is on the sender's domain, and a
 * stored link between the mail and the deal. The notice offers "Annuler"
 * (removes the deal, the link and a card this action made). It is also the
 * touch alternative to dropping a mail on the deals board.
 */
export const DealFromMail = ({
  accountId,
  messageId,
  api,
  linksApi,
}: {
  accountId: string;
  messageId: string;
  api?: ReaderApi;
  linksApi?: MailLinksApi;
}) => {
  const translate = useTranslate();
  const { stages, isPending } = useDealStages();
  const { createDeal, pending } = useMailDeal({
    reader: api,
    links: linksApi,
  });
  const first = stages[0];
  return (
    <IconAction
      action="dealFromMail"
      label={translate("crm.mail_reader.create_deal")}
      disabled={pending || isPending || !first}
      className={paneControlFocus}
      onClick={() =>
        first &&
        void createDeal(
          { accountId, messageId },
          { stage: first.value, index: 0 },
        )
      }
    />
  );
};
