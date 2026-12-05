import { useQuery, useQueryClient } from "@tanstack/react-query";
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
 * The icon that opens the message of a note made from a mail. It comes from
 * the caller's own stored link: the server answers nothing for anyone else.
 * The "Depuis un courrier" mark is a line of the note text, seen by everyone.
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
  const queryClient = useQueryClient();
  const { data: identity } = useGetIdentity();
  const own = useQuery({
    queryKey: ["mail-note-link", noteId, identity?.id],
    enabled: identity !== undefined,
    retry: false,
    queryFn: async () => {
      // One shared accounts request, whatever the number of notes.
      const accounts = await queryClient.fetchQuery({
        queryKey: ["mail", "accounts"],
        queryFn: () => api.listAccounts(),
        staleTime: 60_000,
      });
      const accountId = ownAccountId(accounts, identity?.id);
      if (!accountId) return null;
      const [link] = await links.forEntity(accountId, "note", noteId);
      return link ?? null;
    },
  });
  const link = own.data;
  if (!link) return null;
  return (
    <IconActionLink
      action="open"
      label={translate("crm.mail_reader.open_note_mail")}
      to={`${MAIL_MODULE_PATH}?message=${encodeURIComponent(link.message_id)}`}
    />
  );
};
