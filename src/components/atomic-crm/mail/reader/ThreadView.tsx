import { useQuery } from "@tanstack/react-query";
import { useTranslate } from "ra-core";
import type { ReactNode } from "react";
import { ConversationView } from "./ConversationView";
import { ReplyDock } from "./ReplyDock";
import { MessageReader } from "./MessageReader";
import { createReaderApi, type ReaderApi } from "./readerApi";

const defaultApi = createReaderApi();

/**
 * The messages of one conversation, oldest first. The latest one is open; a
 * click opens or closes another. A single message shows directly, no list.
 * The subject comes first, above the rows, and is drawn once: the messages
 * below it draw no subject of their own. One surface: rows are separated by a
 * thin line, never boxed. No pane outline; a button here only underlines its
 * text.
 */
export const ThreadView = ({
  accountId,
  threadId,
  openId,
  reply,
  api = defaultApi,
}: {
  accountId: string;
  threadId: string;
  /** Message to open first (the one picked in the list); the latest by default. */
  openId?: string;
  /** A composer written under one message of the thread; that message stays open. */
  reply?: { messageId: string; node: ReactNode };
  api?: ReaderApi;
}) => {
  const translate = useTranslate();
  const thread = useQuery({
    queryKey: ["mail", accountId, "thread", threadId],
    queryFn: () => api.getThread(accountId, threadId),
  });

  if (thread.isError) {
    return <p role="alert">{translate("crm.mail_reader.error")}</p>;
  }
  if (!thread.data) {
    return <p aria-busy="true">{translate("crm.mail_reader.loading")}</p>;
  }
  const items = thread.data.items;
  if (items.length <= 1) {
    return items[0] ? (
      <>
        <MessageReader
          key={items[0].id}
          accountId={accountId}
          messageId={items[0].id}
          api={api}
        />
        {reply?.messageId === items[0].id ? (
          <ReplyDock>{reply.node}</ReplyDock>
        ) : null}
      </>
    ) : null;
  }

  return (
    <ConversationView
      accountId={accountId}
      items={items}
      openId={openId}
      reply={reply}
      api={api}
    />
  );
};
