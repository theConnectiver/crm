import { useQuery } from "@tanstack/react-query";
import { useTranslate } from "ra-core";
import type { ReactNode } from "react";
import { MessageReader } from "./reader/MessageReader";
import { createReaderApi, type ReaderApi } from "./reader/readerApi";
import { ThreadView } from "./reader/ThreadView";

const defaultApi = createReaderApi();

/**
 * The message named by the address, shown with its conversation. The thread id
 * is not in the address, so it is read from the message itself (the same query
 * the reader uses, so the message is fetched once). `reply`, when given, is the
 * composer written under this message.
 */
export const OpenMessage = ({
  accountId,
  messageId,
  api = defaultApi,
  reply,
}: {
  accountId: string;
  messageId: string;
  api?: ReaderApi;
  reply?: ReactNode;
}) => {
  const translate = useTranslate();
  const content = useQuery({
    queryKey: ["mail", accountId, "content", messageId, false],
    queryFn: () => api.getContent(accountId, messageId, { showImages: false }),
  });
  if (content.isError) {
    return <p role="alert">{translate("crm.mail_reader.error")}</p>;
  }
  if (!content.data) {
    return <p aria-busy="true">{translate("crm.mail_reader.loading")}</p>;
  }
  const threadId = content.data.threadId;
  return threadId ? (
    <ThreadView
      key={messageId}
      accountId={accountId}
      threadId={threadId}
      openId={messageId}
      reply={reply ? { messageId, node: reply } : undefined}
      api={api}
    />
  ) : (
    <>
      <MessageReader
        key={messageId}
        accountId={accountId}
        messageId={messageId}
        barOwned
        api={api}
      />
      {reply ? <div className="mt-3 border-t pt-3">{reply}</div> : null}
    </>
  );
};
