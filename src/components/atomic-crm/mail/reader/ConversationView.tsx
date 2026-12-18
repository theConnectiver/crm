import { useLocaleState, useTranslate } from "ra-core";
import {
  Fragment,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useIdentities } from "../identities/useIdentities";
import { isOwn } from "./conversation";
import { groupByDay } from "./conversationDays";
import { MessageBubble } from "./MessageBubble";
import type { ReaderApi, ThreadItem } from "./readerApi";

const name = ({ name, email }: { name: string | null; email: string }) =>
  name || email;

/**
 * A thread read like a chat: oldest message at the top, the view scrolled to
 * the latest on opening, a separator per day, the subject and the participants
 * in the header. The latest message (or `openId`) is open; older ones fold to
 * their preview and open on click.
 */
export const ConversationView = ({
  accountId,
  items,
  openId,
  reply,
  api,
}: {
  accountId: string;
  items: ThreadItem[];
  openId?: string;
  reply?: { messageId: string; node: ReactNode };
  api: ReaderApi;
}) => {
  const translate = useTranslate();
  const [locale] = useLocaleState();
  const { identities } = useIdentities(accountId);
  const [toggled, setToggled] = useState<ReadonlySet<string>>(new Set());
  const end = useRef<HTMLDivElement>(null);

  const conversation = useMemo(
    () => items.map((item) => ({ ...item, own: isOwn(item.from, identities) })),
    [items, identities],
  );
  const groups = useMemo(
    () => groupByDay(conversation, locale),
    [conversation, locale],
  );
  const participants = useMemo(() => {
    const seen = new Set<string>();
    return items
      .flatMap((item) => item.from)
      .filter(
        (a) =>
          !seen.has(a.email.toLowerCase()) && seen.add(a.email.toLowerCase()),
      )
      .map(name);
  }, [items]);

  useEffect(() => {
    end.current?.scrollIntoView?.({ block: "end" });
  }, [items.length]);

  const first = openId ?? items[items.length - 1]?.id;
  const isOpen = (id: string) =>
    id === reply?.messageId || (id === first) !== toggled.has(id);
  // The D key belongs to the last open message, so one press opens one dialog.
  const shortcutOwner = [...items].reverse().find((i) => isOpen(i.id))?.id;
  const toggle = (id: string) =>
    setToggled((now) => {
      const next = new Set(now);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  return (
    <section
      aria-label={translate("crm.mail_reader.thread", {
        smart_count: items.length,
      })}
    >
      <header className="mb-3 flex flex-col gap-0.5">
        <h2 className="text-[22px] leading-tight font-semibold">
          {items[items.length - 1]?.subject ||
            translate("crm.mail_reader.no_subject")}
        </h2>
        <p className="truncate text-xs text-muted-foreground">
          {participants.join(", ")}
        </p>
      </header>
      <div
        role="log"
        aria-label={translate("crm.mail_reader.conversation")}
        className="flex flex-col gap-3"
      >
        {groups.map((group, index) => (
          <div key={`${group.key}-${index}`} className="flex flex-col gap-3">
            {group.label ? (
              <p className="self-center rounded-full bg-sub px-3 py-0.5 text-xs text-muted-foreground">
                <time>{group.label}</time>
              </p>
            ) : null}
            <ol className="flex flex-col gap-3">
              {group.items.map((item) => (
                <Fragment key={item.id}>
                  <MessageBubble
                    accountId={accountId}
                    item={item}
                    open={isOpen(item.id)}
                    onToggle={() => toggle(item.id)}
                    dealShortcut={item.id === shortcutOwner}
                    api={api}
                  />
                  {reply?.messageId === item.id ? (
                    <li className="border-t pt-3">{reply.node}</li>
                  ) : null}
                </Fragment>
              ))}
            </ol>
          </div>
        ))}
        <div ref={end} />
      </div>
    </section>
  );
};
