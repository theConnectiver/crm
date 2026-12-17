import { useQueryClient } from "@tanstack/react-query";
import { Inbox } from "lucide-react";
import { useTranslate } from "ra-core";
import { useState, type Ref } from "react";
import { EmptyState } from "../../misc/EmptyState";
import { ErrorState } from "../../misc/ErrorState";
import { IconAction, IconSelect } from "../../misc/IconAction";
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
import { AgendaDropTray } from "./AgendaDropTray";
import { LoadingState } from "../../misc/LoadingState";
import { MAIL_LIST_LOADING_HEIGHT } from "./rowMetrics";

const SORT_KEYS = ["newest", "oldest", "sender", "subject", "size"] as const;
export type SortKey = (typeof SORT_KEYS)[number];

// The one compose button. On a phone it floats above the tab bar (the bar's
// height comes from the shell; 0 when the screen is shown alone); from 768 px
// it is a 40 px primary icon button at the end of the header row.
const COMPOSE_CLASS =
  "max-md:fixed max-md:right-4 max-md:bottom-[calc(var(--tab-bar-height,0px)+1rem)] max-md:z-30 max-md:size-14 max-md:rounded-full max-md:shadow-lg md:shadow-sm max-md:[&_svg:not([class*='size-'])]:size-6 md:size-10";

/**
 * The middle pane: a one-line header (folders, title and counters, filters,
 * sort, compose), the search (plain and advanced), the actions on the selected
 * messages, the rows and the paging. It owns no data;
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
  accountOf,
  onRowAction,
  foldersLabel,
  foldersExpanded,
  onFolders,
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
  onRefresh,
  refreshing,
  maxPosition,
}: {
  title: string;
  isSearch: boolean;
  folders: FolderNode[];
  folderId: string | undefined;
  page: MessagePage | undefined;
  error: unknown;
  pageSize: number;
  /** Highest position the server accepts; Next stops before passing it. */
  maxPosition?: number;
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
  accountOf?: (id: string) => string;
  onRowAction?: (
    id: string,
    action: "archive" | "trash" | "markRead" | "markUnread",
  ) => void;
  /** Name of the folders button: it shows the open folder. */
  foldersLabel: string;
  /** True while the folders are shown (inline pane or drawer). */
  foldersExpanded: boolean;
  /** The folders button: opens the drawer, or folds the inline pane. */
  onFolders: () => void;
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
  onRefresh: () => void;
  refreshing: boolean;
}) => {
  const translate = useTranslate();
  const client = useQueryClient();
  const [advanced, setAdvanced] = useState(false);
  const shown = page ? page.items : [];
  const first = page && page.items.length > 0 ? page.position + 1 : 0;
  const last = page ? page.position + page.items.length : 0;
  return (
    <>
      <div className="flex flex-col border-b bg-card">
        <div className="flex min-h-11 items-center gap-1 px-2 md:min-h-14 md:px-4">
          <IconAction
            action="folders"
            aria-expanded={foldersExpanded}
            label={foldersLabel}
            className={paneControlFocus}
            onClick={onFolders}
          />
          <div className="flex min-w-0 flex-1 flex-col px-1">
            <h2
              className="truncate text-lg leading-tight font-semibold tracking-[-0.02em]"
              title={title}
            >
              {title}
            </h2>
            <span className="truncate text-xs leading-tight text-muted-foreground">
              {summary}
            </span>
          </div>
          <IconAction
            action="refresh"
            label={translate("crm.mail.panes.refresh")}
            disabled={refreshing}
            aria-busy={refreshing}
            className={`${paneControlFocus} ${refreshing ? "[&_svg]:animate-spin" : ""}`}
            onClick={onRefresh}
          />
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
            action="advancedSearch"
            aria-expanded={advanced}
            label={translate("crm.mail.filters.advanced")}
            className={`${advanced ? "bg-act" : ""} ${paneControlFocus}`}
            onClick={() => setAdvanced((on) => !on)}
          />
          <IconSelect
            action="sort"
            label={translate("crm.mail.list.sort")}
            value={sortKey}
            onChange={(event) => onSort(event.target.value as SortKey)}
          >
            {SORT_KEYS.map((key) => (
              <option key={key} value={key}>
                {translate(`crm.mail.list.sort_${key}`)}
              </option>
            ))}
          </IconSelect>
          <IconAction
            action="compose"
            variant="default"
            data-focus-key="compose:new"
            label={translate("crm.mail_compose.title")}
            className={`${paneControlFocus} ${COMPOSE_CLASS}`}
            onClick={onCompose}
          />
        </div>
        <div className="px-3 pb-1.5 md:px-4 md:pb-3">
          <SearchBox key={accountKey} value={q} onSearch={onSearch} />
        </div>
        {advanced ? (
          <div className="px-4 pb-3">
            <AdvancedSearch filters={filters} onChange={onFilters} />
          </div>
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
          accountId={accountKey || undefined}
          accountOf={accountOf}
          onRowAction={onRowAction}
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
        <LoadingState height={MAIL_LIST_LOADING_HEIGHT} />
      )}
      {page && page.total > 0 ? (
        <div className="mt-auto flex items-center justify-end gap-2 border-t px-4 py-2 text-sm max-md:pr-20">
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
            disabled={
              last >= page.total ||
              (maxPosition !== undefined && position + pageSize > maxPosition)
            }
            className={paneControlFocus}
            onClick={() => onPosition(position + pageSize)}
          />
        </div>
      ) : null}
      <AgendaDropTray />
    </>
  );
};
