import { MessagesSquare } from "lucide-react";
import {
  useGetRecordRepresentation,
  useRecordContext,
  useTranslate,
} from "ra-core";
import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type UIEvent,
} from "react";

import { Skeleton } from "@/components/ui/skeleton";
import { createReaderApi, type ReaderApi } from "../../mail/reader/readerApi";
import { EmptyState } from "../../misc/EmptyState";
import { ErrorState } from "../../misc/ErrorState";
import { IconAction } from "../../misc/IconAction";
import type { Contact } from "../../types";
import { CARD_RENDERERS } from "../cards/cardRegistry";
import { OutboxBubbles } from "../composer/OutboxBubbles";
import { useOutbox } from "../composer/useHubSend";
import { DaySeparator } from "./DaySeparator";
import { SubjectDivider } from "./SubjectDivider";
import { timelineApi, type TimelineApi } from "./timelineApi";
import { buildRows } from "./timelineRows";
import { useTimeline } from "./useTimeline";

const defaultReader = createReaderApi();

/** Within this distance of the bottom the view follows new bubbles. */
const NEAR_BOTTOM_PX = 80;

/**
 * The thread slot of the hub: a bottom-anchored `role="log"` of bubbles and
 * cards, oldest at the top. Older items load by keyset when the top comes into
 * view; the scroll position is kept when they are added above. The log is the
 * scroll container (one focus outline on it), its height is bounded so the
 * docked composer of HUB-19 can sit right under it.
 */
export const Timeline = ({
  api = timelineApi,
  reader = defaultReader,
}: {
  api?: TimelineApi;
  reader?: ReaderApi;
}) => {
  const record = useRecordContext<Contact>();
  if (!record) return null;
  return <TimelineBody record={record} api={api} reader={reader} />;
};

const BubbleSkeletons = ({ count }: { count: number }) => (
  <div
    data-slot="timeline-skeleton"
    aria-hidden="true"
    className="flex flex-col gap-2"
  >
    {Array.from({ length: count }, (_, index) => (
      <Skeleton
        key={index}
        className={
          index % 2 === 0
            ? "h-14 w-2/3 self-start rounded-2xl"
            : "h-14 w-1/2 self-end rounded-2xl"
        }
      />
    ))}
  </div>
);

const TimelineBody = ({
  record,
  api,
  reader,
}: {
  record: Contact;
  api: TimelineApi;
  reader: ReaderApi;
}) => {
  const translate = useTranslate();
  const getName = useGetRecordRepresentation("contacts");
  const name = record.first_name?.trim() || String(getName(record));
  const timeline = useTimeline(record.id, api);
  const {
    items,
    hasNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
    fetchNextPage,
  } = timeline;
  const rows = useMemo(() => buildRows(items), [items]);
  // Messages just sent from the composer: pending bubbles until their mail is here.
  const outbox = useOutbox(record.id);
  const mailIds = useMemo(
    () => new Set(items.filter((i) => i.kind === "mail").map((i) => i.id)),
    [items],
  );
  const pending = outbox.filter(
    (item) => !(item.emailId && mailIds.has(item.emailId)),
  ).length;

  const scroller = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const top = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const restore = useRef<{ height: number; top: number } | null>(null);
  const initialised = useRef(false);
  const last = items[items.length - 1];
  const lastKey = last ? `${last.kind}:${last.id}` : "";

  const loadOlder = async () => {
    const el = scroller.current;
    if (!el) return;
    restore.current = { height: el.scrollHeight, top: el.scrollTop };
    const result = await fetchNextPage();
    if (result.isError) restore.current = null;
  };

  // First paint at the bottom; older items keep the reading position; a new
  // item scrolls into view only when the reader was already at the bottom.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || items.length === 0) return;
    if (restore.current) {
      el.scrollTop =
        restore.current.top + (el.scrollHeight - restore.current.height);
      restore.current = null;
      return;
    }
    if (!initialised.current || stick.current) {
      el.scrollTop = el.scrollHeight;
      initialised.current = true;
    }
  }, [items.length, lastKey, pending]);

  // A body that finishes loading grows its bubble: keep the bottom in view.
  useEffect(() => {
    const el = scroller.current;
    const content = inner.current;
    if (!el || !content || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (stick.current) el.scrollTop = el.scrollHeight;
    });
    observer.observe(content);
    return () => observer.disconnect();
  }, []);

  // The top marker comes into view: load the older page.
  useEffect(() => {
    const el = scroller.current;
    const marker = top.current;
    if (
      !el ||
      !marker ||
      !hasNextPage ||
      isFetchingNextPage ||
      isFetchNextPageError ||
      typeof IntersectionObserver === "undefined"
    ) {
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) void loadOlder();
      },
      { root: el, rootMargin: "200px 0px 0px 0px" },
    );
    observer.observe(marker);
    return () => observer.disconnect();
    // loadOlder only reads refs and the stable fetchNextPage.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasNextPage, isFetchingNextPage, isFetchNextPageError, items.length]);

  const onScroll = (event: UIEvent<HTMLDivElement>) => {
    const el = event.currentTarget;
    stick.current =
      el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM_PX;
  };

  const showInitialError =
    timeline.isError && !isFetchNextPageError && items.length === 0;

  let body;
  if (timeline.isPending) {
    body = <BubbleSkeletons count={3} />;
  } else if (showInitialError) {
    body = (
      <ErrorState
        error={timeline.error}
        onRetry={() => void timeline.refetch()}
      />
    );
  } else if (items.length === 0 && pending === 0) {
    body = (
      <EmptyState
        icon={MessagesSquare}
        title={translate("crm.hub.timeline.empty", { name })}
      />
    );
  } else {
    body = rows.map(({ item, showDay, showSubject }) => {
      const Card = CARD_RENDERERS[item.kind];
      if (!Card) return null;
      return (
        <Fragment key={`${item.kind}:${item.id}`}>
          {showDay ? <DaySeparator ts={item.ts} /> : null}
          {showSubject && item.kind === "mail" ? (
            <SubjectDivider subject={item.subject} />
          ) : null}
          <Card item={item} contactName={name} reader={reader} />
        </Fragment>
      );
    });
  }

  return (
    <div
      ref={scroller}
      role="log"
      aria-live="polite"
      aria-relevant="additions"
      aria-label={translate("crm.hub.timeline.title")}
      aria-busy={timeline.isPending}
      tabIndex={0}
      data-slot="hub-timeline"
      onScroll={onScroll}
      className="flex max-h-[calc(100dvh-18rem)] min-h-48 flex-col overflow-y-auto overscroll-contain outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring md:max-h-[calc(100dvh-12rem)]"
    >
      <div ref={inner} className="mt-auto flex flex-col gap-2 py-2">
        <div ref={top} aria-hidden="true" className="h-px shrink-0" />
        {isFetchNextPageError ? (
          <div className="flex justify-center">
            <IconAction
              action="retry"
              label={translate("crm.hub.timeline.load_older_retry")}
              onClick={() => void loadOlder()}
            />
          </div>
        ) : null}
        {isFetchingNextPage ? <BubbleSkeletons count={2} /> : null}
        {body}
        <OutboxBubbles contactId={record.id} sentEmailIds={mailIds} />
      </div>
    </div>
  );
};
