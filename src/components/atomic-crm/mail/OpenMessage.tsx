import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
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
  onOpenRead,
}: {
  accountId: string;
  messageId: string;
  api?: ReaderApi;
  reply?: ReactNode;
  /** Called once with the unread messages that opening this one reads. */
  onOpenRead?: (ids: string[]) => void;
}) => {
  const translate = useTranslate();
  const content = useQuery({
    queryKey: ["mail", accountId, "content", messageId, false],
    queryFn: () => api.getContent(accountId, messageId, { showImages: false }),
  });
  const threadId = content.data?.threadId ?? null;
  // Same query as the thread view, so the conversation is fetched once.
  const thread = useQuery({
    queryKey: ["mail", accountId, "thread", threadId],
    queryFn: () => api.getThread(accountId, threadId!),
    enabled: threadId !== null,
  });
  // Messages already read by opening: a later "mark as unread" while the same
  // message stays open is not undone.
  const autoRead = useRef(new Set<string>());
  useEffect(() => {
    if (!onOpenRead || !content.data) return;
    let ids: string[];
    if (threadId === null) ids = [messageId];
    else if (thread.data)
      ids = thread.data.items
        .filter((m) => !m.keywords.$seen && !m.keywords.$draft)
        .map((m) => m.id);
    else return;
    const fresh = ids.filter((id) => !autoRead.current.has(id));
    if (fresh.length === 0) return;
    fresh.forEach((id) => autoRead.current.add(id));
    onOpenRead(fresh);
  }, [content.data, thread.data, threadId, messageId, onOpenRead]);
  if (content.isError) {
    return <p role="alert">{translate("crm.mail_reader.error")}</p>;
  }
  if (!content.data) {
    return <p aria-busy="true">{translate("crm.mail_reader.loading")}</p>;
  }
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
        api={api}
      />
      {reply ? <div className="mt-3 border-t pt-3">{reply}</div> : null}
    </>
  );
};
