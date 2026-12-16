import { useQuery } from "@tanstack/react-query";
import { useTranslate } from "ra-core";
import { useState, type ReactNode } from "react";
import { MessageReader } from "./MessageReader";
import { createReaderApi, type ReaderApi } from "./readerApi";

const defaultApi = createReaderApi();

const sender = ({ name, email }: { name: string | null; email: string }) =>
  name || email;

const initials = (name: string): string =>
  name
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join("");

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
  const [toggled, setToggled] = useState<ReadonlySet<string>>(new Set());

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
  const first = openId ?? items[items.length - 1]?.id;
  const isOpen = (id: string) =>
    id === reply?.messageId || (id === first) !== toggled.has(id);
  // The D key belongs to the last open message, so one press opens one dialog.
  const shortcutOwner = [...items]
    .reverse()
    .find((item) => isOpen(item.id))?.id;
  const toggle = (id: string) =>
    setToggled((now) => {
      const next = new Set(now);
      if (!next.delete(id)) next.add(id);
      return next;
    });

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
          <div className="mt-3 border-t pt-3">{reply.node}</div>
        ) : null}
      </>
    ) : null;
  }

  return (
    <section
      aria-label={translate("crm.mail_reader.thread", {
        smart_count: items.length,
      })}
    >
      <h2 className="text-[22px] leading-tight font-semibold">
        {items[items.length - 1]?.subject ||
          translate("crm.mail_reader.no_subject")}
      </h2>
      <ol className="mt-2 divide-y">
        {items.map((item) => (
          <li key={item.id} className="py-2">
            <button
              type="button"
              aria-expanded={isOpen(item.id)}
              onClick={() => toggle(item.id)}
              className="flex min-h-11 w-full items-center gap-3 text-left text-sm outline-none focus-visible:underline"
            >
              <span
                aria-hidden="true"
                className="flex size-8 shrink-0 items-center justify-center rounded-full bg-act text-xs font-semibold"
              >
                {initials(item.from[0] ? sender(item.from[0]) : "")}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">
                  {item.from[0] ? sender(item.from[0]) : ""}
                </span>
                <span className="block truncate text-xs text-muted-foreground">
                  {item.preview}
                </span>
              </span>
            </button>
            {isOpen(item.id) ? (
              <MessageReader
                key={item.id}
                accountId={accountId}
                messageId={item.id}
                showSubject={false}
                dealShortcut={item.id === shortcutOwner}
                api={api}
              />
            ) : null}
            {reply?.messageId === item.id ? (
              <div className="mt-3 border-t pt-3">{reply.node}</div>
            ) : null}
          </li>
        ))}
      </ol>
    </section>
  );
};
