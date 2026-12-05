import { useQueryClient } from "@tanstack/react-query";
import { Inbox } from "lucide-react";
import { useTranslate } from "ra-core";
import { useState, type Ref } from "react";
import { EmptyState } from "../../misc/EmptyState";
import { ErrorState } from "../../misc/ErrorState";
import { IconAction } from "../../misc/IconAction";
import { MessageActions } from "../actions/MessageActions";
import type { FolderNode } from "../folders/folderTree";
import type {
  MailMessage,
  MessageAction,
  MessagePage,
} from "../mailbox-switch/mailApi";
import { paneControlFocus } from "../paneFocus";
import { AdvancedSearch } from "../search/AdvancedSearch";
import { SearchBox } from "../search/SearchBox";
import { hasAdvancedFilters, type ListFilters } from "./filterMessages";
import { MessageList } from "./MessageList";
import { MessageListSkeleton } from "./MessageListSkeleton";

const SORT_KEYS = ["newest", "oldest", "sender", "subject", "size"] as const;
export type SortKey = (typeof SORT_KEYS)[number];

/**
 * The middle pane: title and counters, the search (plain and advanced), the
 * actions on the selected messages, the rows and the paging. It owns no data;
 * the module hands it the page and the handlers.
 */
export const ListPane = ({
  title,
  isSearch,
  folders,
  folderId,
  page,
  error,
  pageSize,
  position,
  accountKey,
  q,
  filters,
  sortKey,
  selected,
  openId,
  notice,
  sent,
  acting,
  toolbarRef,
  summary,
  boxName,
  onSearch,
  onFilters,
  onSort,
  onPosition,
  onToggle,
  onToggleAll,
  onAction,
  onFlag,
  onOpen,
  onCompose,
}: {
  title: string;
  isSearch: boolean;
  folders: FolderNode[];
  folderId: string | undefined;
  page: MessagePage | undefined;
  error: unknown;
  pageSize: number;
  position: number;
  /** Changes when the mailbox changes, so the search field starts empty. */
  accountKey: string;
  q: string;
  filters: ListFilters;
  sortKey: SortKey;
  selected: ReadonlySet<string>;
  openId: string | null;
  notice: string | null;
  sent: boolean;
  acting: boolean;
  toolbarRef: Ref<HTMLDivElement>;
  summary: string;
  boxName: (message: MailMessage) => string | null;
  onSearch: (q: string) => void;
  onFilters: (next: ListFilters) => void;
  onSort: (key: SortKey) => void;
  onPosition: (position: number) => void;
  onToggle: (id: string) => void;
  onToggleAll: (ids: string[] | null) => void;
  onAction: (action: MessageAction, mailboxId?: string) => void;
  onFlag: (id: string, flagged: boolean) => void;
  onOpen: (id: string) => void;
  onCompose: () => void;
}) => {
  const translate = useTranslate();
  const client = useQueryClient();
  const [advanced, setAdvanced] = useState(false);
  const shown = page ? page.items : [];
  const first = page && page.items.length > 0 ? page.position + 1 : 0;
  const last = page ? page.position + page.items.length : 0;
  return (
    <>
      <div className="flex flex-col gap-2.5 border-b px-4 py-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-1 flex-col">
            <h2
              className="line-clamp-2 text-base font-semibold break-words"
              title={title}
            >
              {title}
            </h2>
            <span className="text-xs text-muted-foreground">{summary}</span>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <IconAction
              action="unreadOnly"
              filled={filters.unreadOnly}
              aria-pressed={filters.unreadOnly}
              label={translate("crm.mail.list.unread_only")}
              className={`${filters.unreadOnly ? "bg-act" : ""} ${paneControlFocus}`}
              onClick={() =>
                onFilters({ ...filters, unreadOnly: !filters.unreadOnly })
              }
            />
            <IconAction
              action="compose"
              data-focus-key="compose:new"
              label={translate("crm.mail_compose.title")}
              className={paneControlFocus}
              onClick={onCompose}
            />
          </div>
        </div>
        <SearchBox key={accountKey} value={q} onSearch={onSearch} />
        <div className="flex items-center justify-between gap-2">
          <IconAction
            action="advancedSearch"
            aria-expanded={advanced}
            label={translate("crm.mail.filters.advanced")}
            className={`${advanced ? "bg-act" : ""} ${paneControlFocus}`}
            onClick={() => setAdvanced((on) => !on)}
          />
          <select
            aria-label={translate("crm.mail.list.sort")}
            value={sortKey}
            onChange={(event) => onSort(event.target.value as SortKey)}
            className="min-h-8 min-w-0 rounded-md bg-transparent px-1 text-xs outline-none focus-visible:underline max-md:min-h-11"
          >
            {SORT_KEYS.map((key) => (
              <option key={key} value={key}>
                {translate(`crm.mail.list.sort_${key}`)}
              </option>
            ))}
          </select>
        </div>
        {advanced ? (
          <AdvancedSearch filters={filters} onChange={onFilters} />
        ) : null}
      </div>
      <MessageActions
        count={selected.size}
        folders={folders}
        currentFolderId={folderId}
        disabled={acting}
        toolbarRef={toolbarRef}
        onAction={onAction}
        onClear={() => onToggleAll(null)}
      />
      {notice ? (
        <p role="alert" className="px-4 py-2 text-sm text-destructive">
          {notice}
        </p>
      ) : null}
      {sent ? (
        <p role="status" className="px-4 py-2 text-sm">
          {translate("crm.mail_compose.sent")}
        </p>
      ) : null}
      {error ? (
        <ErrorState
          error={error}
          onRetry={() => void client.invalidateQueries({ queryKey: ["mail"] })}
        />
      ) : page && page.items.length === 0 ? (
        <EmptyState
          icon={Inbox}
          title={translate(
            isSearch
              ? "crm.mail.list.no_result"
              : hasAdvancedFilters(filters) || filters.unreadOnly
                ? "crm.mail.list.filtered_empty"
                : "crm.mail.list.empty",
          )}
        />
      ) : page ? (
        <MessageList
          messages={shown}
          selected={selected}
          openId={openId}
          boxName={boxName}
          onOpen={onOpen}
          onFlag={onFlag}
          onToggle={onToggle}
          onToggleAll={(all) =>
            onToggleAll(all ? shown.map((m) => m.id) : null)
          }
        />
      ) : (
        <MessageListSkeleton />
      )}
      {page && page.total > 0 ? (
        <div className="mt-auto flex items-center justify-end gap-2 border-t px-4 py-2 text-sm">
          <span
            role="status"
            aria-live="polite"
            className="text-muted-foreground"
          >
            {translate("crm.mail.list.range", {
              first,
              last,
              total: page.total,
            })}
          </span>
          <IconAction
            action="previousPage"
            label={translate("crm.mail.list.previous")}
            disabled={position === 0}
            className={paneControlFocus}
            onClick={() => onPosition(Math.max(0, position - pageSize))}
          />
          <IconAction
            action="nextPage"
            label={translate("crm.mail.list.next")}
            disabled={last >= page.total}
            className={paneControlFocus}
            onClick={() => onPosition(position + pageSize)}
          />
        </div>
      ) : null}
    </>
  );
};
