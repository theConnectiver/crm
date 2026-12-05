import { useQuery } from "@tanstack/react-query";
import { useGetIdentity, useTranslate } from "ra-core";
import { IconActionLink } from "../misc/IconAction";
import { MAIL_MODULE_PATH } from "../mail/route";
import {
  createMailLinksApi,
  type MailLinksApi,
} from "../mail/links/mailLinksApi";
import { createMailApi, type MailApi } from "../mail/mailbox-switch/mailApi";
import { ownAccountId } from "../mail/mailbox-switch/useMailAccounts";

const mailApi = createMailApi();
const linksApi = createMailLinksApi();

/**
 * "Depuis un courrier" on a note made from a mail. The mark and the icon that
 * opens the message come from the caller's own stored link: the server answers
 * nothing for anyone else, so another user only sees the note text.
 */
export const NoteMailOrigin = ({
  noteId,
  api = mailApi,
  links = linksApi,
}: {
  noteId: number;
  api?: Pick<MailApi, "listAccounts">;
  links?: Pick<MailLinksApi, "forEntity">;
}) => {
  const translate = useTranslate();
  const { data: identity } = useGetIdentity();
  const own = useQuery({
    queryKey: ["mail-note-link", noteId, identity?.id],
    enabled: identity !== undefined,
    retry: false,
    queryFn: async () => {
      const accountId = ownAccountId(await api.listAccounts(), identity?.id);
      if (!accountId) return null;
      const [link] = await links.forEntity(accountId, "note", noteId);
      return link ?? null;
    },
  });
  const link = own.data;
  if (!link) return null;
  return (
    <span className="inline-flex items-center gap-1 text-sm text-muted-foreground">
      {translate("crm.mail_reader.note_from_mail")}
      <IconActionLink
        action="open"
        label={translate("crm.mail_reader.open_note_mail")}
        to={`${MAIL_MODULE_PATH}?message=${encodeURIComponent(link.message_id)}`}
      />
    </span>
  );
};
