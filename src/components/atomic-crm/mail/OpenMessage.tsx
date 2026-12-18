import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { useTranslate } from "ra-core";
import type { ReactNode } from "react";
import { MessageReader } from "./reader/MessageReader";
import { createReaderApi, type ReaderApi } from "./reader/readerApi";
import { ReplyDock } from "./reader/ReplyDock";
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
  isRead,
}: {
  accountId: string;
  messageId: string;
  api?: ReaderApi;
  reply?: ReactNode;
  /** Called once with the unread messages that opening this one reads. */
  onOpenRead?: (ids: string[]) => void;
  /** Whether a message is already known to be read (e.g. from the list). */
  isRead?: (id: string) => boolean;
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
  // Every message present when this one was first opened (read or not): only
  // the unread ones among them are read by opening, and none is read again
  // later, so a "mark as unread" while the same message stays open is kept.
  const known = useRef(new Set<string>());
  useEffect(() => {
    if (!onOpenRead || !content.data) return;
    let all: { id: string; unread: boolean }[];
    if (threadId === null)
      all = [{ id: messageId, unread: !isRead?.(messageId) }];
    else if (thread.data)
      all = thread.data.items.map((m) => ({
        id: m.id,
        unread: !m.keywords.$seen && !m.keywords.$draft,
      }));
    else return;
    const fresh = all.filter((m) => !known.current.has(m.id));
    if (fresh.length === 0) return;
    fresh.forEach((m) => known.current.add(m.id));
    const unread = fresh.filter((m) => m.unread).map((m) => m.id);
    if (unread.length > 0) onOpenRead(unread);
  }, [content.data, thread.data, threadId, messageId, onOpenRead, isRead]);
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
      {reply ? <ReplyDock>{reply}</ReplyDock> : null}
    </>
  );
};
