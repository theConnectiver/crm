import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useTranslate } from "ra-core";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { Card } from "@/components/ui/card";
import { MessageActions } from "./actions/MessageActions";
import { FolderAdmin } from "./folder-admin/FolderAdmin";
import { FolderTree } from "./folders/FolderTree";
import { defaultFolder, flattenFolders } from "./folders/folderTree";
import { ComposeHost } from "./compose/ComposeHost";
import type { ComposeApi } from "./compose/composeApi";
import { composeParam, parseComposeParam } from "./compose/composeParam";
import { MessageList } from "./list/MessageList";
import { MailboxSwitch } from "./mailbox-switch/MailboxSwitch";
import {
  createMailApi,
  type ActionResult,
  type MailApi,
  type MessageAction,
  type MessageQuery,
} from "./mailbox-switch/mailApi";
import { OpenMessage } from "./OpenMessage";
import type { ReaderApi } from "./reader/readerApi";
import { SearchBox } from "./search/SearchBox";

const PAGE_SIZE = 50;

const SORTS = {
  newest: { sort: "receivedAt", order: "desc" },
  oldest: { sort: "receivedAt", order: "asc" },
  sender: { sort: "from", order: "asc" },
  subject: { sort: "subject", order: "asc" },
  size: { sort: "size", order: "desc" },
} as const satisfies Record<string, Pick<MessageQuery, "sort" | "order">>;
type SortKey = keyof typeof SORTS;

/** Address parameter naming the message open in the reader (a reload keeps it). */
const MESSAGE_PARAM = "message";

const defaultApi = createMailApi();

const linkButton =
  "px-2 py-1 text-sm rounded hover:bg-muted disabled:opacity-50 outline-none focus-visible:underline";

const messageOf = (error: unknown): string =>
  error instanceof Error && error.message ? error.message : String(error);

/**
 * Mail module: mailbox switcher, folder tree with counters, message list
 * (paging, sort, search), actions and folder management. The server decides
 * which mailbox the user may open; nothing here widens that.
 */
export const MailModule = ({
  api = defaultApi,
  readerApi,
  composeApi,
}: {
  api?: MailApi;
  readerApi?: ReaderApi;
  composeApi?: ComposeApi;
}) => {
  const translate = useTranslate();
  const client = useQueryClient();
  const [params, setParams] = useSearchParams();
  const openId = params.get(MESSAGE_PARAM);
  const composing = parseComposeParam(params.get("compose")) !== null;
  const detailOpen = composing || openId !== null;
  // Changes one parameter and keeps the others; a new entry in the history,
  // so the browser's back button goes back to the list.
  const setParam = (name: string, value: string | null, replace = false) =>
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        if (value === null) next.delete(name);
        else next.set(name, value);
        return next;
      },
      { replace },
    );
  // Focus follows the panes (on a phone only one shows at a time). `focusDetail`
  // asks to move focus into the detail pane once it shows; `returnKey` names the
  // control (`data-focus-key`) that gets focus back when the detail closes.
  const root = useRef<HTMLDivElement>(null);
  const detail = useRef<HTMLDivElement>(null);
  const focusDetail = useRef(false);
  const returnKey = useRef<string | null>(null);
  const was = useRef({ detailOpen, composing });
  useEffect(() => {
    const before = was.current;
    was.current = { detailOpen, composing };
    if (focusDetail.current && detailOpen) {
      focusDetail.current = false;
      detail.current?.focus();
      return;
    }
    const closed =
      (before.composing && !composing) || (before.detailOpen && !detailOpen);
    if (closed && returnKey.current) {
      const key = returnKey.current;
      returnKey.current = null;
      root.current
        ?.querySelector<HTMLElement>(`[data-focus-key="${CSS.escape(key)}"]`)
        ?.focus();
    }
  }, [detailOpen, composing, openId]);
  const openCompose = (value: string, key: string) => {
    focusDetail.current = true;
    returnKey.current = key;
    setParam("compose", value);
  };
  const openMessage = (id: string) => {
    focusDetail.current = true;
    returnKey.current = `message:${id}`;
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      next.set(MESSAGE_PARAM, id);
      next.delete("compose");
      return next;
    });
  };
  const closeDetail = () =>
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        next.delete(MESSAGE_PARAM);
        next.delete("compose");
        return next;
      },
      { replace: true },
    );

  const accounts = useQuery({
    queryKey: ["mail", "accounts"],
    queryFn: () => api.listAccounts(),
  });
  const [chosenAccount, setChosenAccount] = useState<string | null>(null);
  const accountId = chosenAccount ?? accounts.data?.[0]?.accountId ?? null;

  const [chosenFolder, setChosenFolder] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("newest");
  const [position, setPosition] = useState(0);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [notice, setNotice] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  const foldersQuery = useQuery({
    queryKey: ["mail", accountId, "folders"],
    queryFn: () => api.listMailboxes(accountId!),
    enabled: accountId !== null,
  });
  const folders = useMemo(
    () => flattenFolders(foldersQuery.data ?? []),
    [foldersQuery.data],
  );
  const folder =
    folders.find((f) => f.id === chosenFolder) ??
    defaultFolder(foldersQuery.data ?? []);
  const folderId = folder?.id;

  const messages = useQuery({
    queryKey: [
      "mail",
      accountId,
      "messages",
      { folderId, q, sortKey, position },
    ],
    queryFn: () =>
      api.listMessages(accountId!, {
        // A search covers the whole mailbox; without one, the open folder.
        mailboxId: q ? undefined : folderId,
        q: q || undefined,
        position,
        limit: PAGE_SIZE,
        ...SORTS[sortKey],
      }),
    enabled: accountId !== null && (q !== "" || folderId !== undefined),
    placeholderData: keepPreviousData,
  });

  const refresh = () =>
    client.invalidateQueries({ queryKey: ["mail", accountId] });
  const resetView = () => {
    setPosition(0);
    setSelected(new Set());
    setNotice(null);
    setSent(false);
  };

  const toolbar = useRef<HTMLDivElement>(null);
  const act = useMutation({
    mutationFn: (input: { action: MessageAction; mailboxId?: string }) =>
      api.act(accountId!, { ids: [...selected], ...input }),
    onSuccess: (result: ActionResult) => {
      toolbar.current?.focus();
      setSelected(new Set());
      setNotice(
        result.failed.length > 0
          ? translate("crm.mail.actions.failed", {
              smart_count: result.failed.length,
              reason: result.failed[0]?.message ?? "",
            })
          : null,
      );
      void refresh();
    },
    onError: (error) => setNotice(messageOf(error)),
  });

  const page = messages.data;
  const first = page && page.items.length > 0 ? page.position + 1 : 0;
  const last = page ? page.position + page.items.length : 0;

  return (
    <Card
      ref={root}
      className="flex-col md:flex-row gap-0 p-0 overflow-hidden min-h-96"
    >
      <div
        className={`${detailOpen ? "hidden md:flex" : "flex"} md:w-72 shrink-0 md:border-r flex-col focus-within:ring-2 focus-within:ring-inset focus-within:ring-ring`}
      >
        <div className="p-3 border-b flex flex-col gap-3">
          <MailboxSwitch
            accounts={accounts.data ?? []}
            value={accountId ?? ""}
            onChange={(next) => {
              setChosenAccount(next);
              setChosenFolder(null);
              setQ("");
              resetView();
              // The open message and composer belong to the previous mailbox.
              returnKey.current = null;
              closeDetail();
            }}
          />
          <SearchBox
            key={accountId ?? ""}
            value={q}
            onSearch={(next) => {
              setQ(next);
              resetView();
            }}
          />
        </div>
        {foldersQuery.isError ? (
          <p role="alert" className="p-3 text-sm text-destructive">
            {messageOf(foldersQuery.error)}
          </p>
        ) : (
          <FolderTree
            folders={folders}
            selectedId={q ? undefined : folderId}
            onSelect={(id) => {
              setChosenFolder(id);
              setQ("");
              resetView();
            }}
          />
        )}
        {accountId ? (
          <FolderAdmin
            api={api}
            accountId={accountId}
            folder={folder}
            onChanged={() => void refresh()}
            onDeleted={() => {
              setChosenFolder(null);
              resetView();
            }}
          />
        ) : null}
      </div>
      <div
        className={`${detailOpen ? "hidden md:flex" : "flex"} grow min-w-0 flex-col focus-within:ring-2 focus-within:ring-inset focus-within:ring-ring`}
      >
        <div className="flex items-center justify-between gap-3 px-4 py-2 border-b">
          <h2 className="text-base font-semibold truncate">
            {q
              ? translate("crm.mail.list.results", { q })
              : (folder?.name ?? "")}
          </h2>
          <button
            type="button"
            disabled={accountId === null}
            data-focus-key="compose:new"
            onClick={() => openCompose(composeParam.new, "compose:new")}
            className={linkButton}
          >
            {translate("crm.mail_compose.title")}
          </button>
          <select
            aria-label={translate("crm.mail.list.sort")}
            value={sortKey}
            onChange={(event) => {
              setSortKey(event.target.value as SortKey);
              resetView();
            }}
            className="bg-transparent text-sm outline-none focus-visible:underline"
          >
            {(Object.keys(SORTS) as SortKey[]).map((key) => (
              <option key={key} value={key}>
                {translate(`crm.mail.list.sort_${key}`)}
              </option>
            ))}
          </select>
        </div>
        <MessageActions
          count={selected.size}
          folders={folders}
          currentFolderId={folderId}
          disabled={act.isPending}
          toolbarRef={toolbar}
          onAction={(action, mailboxId) => act.mutate({ action, mailboxId })}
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
        {messages.isError ? (
          <p role="alert" className="p-4 text-sm text-destructive">
            {messageOf(messages.error)}
          </p>
        ) : page && page.items.length === 0 ? (
          <p className="p-4 text-sm text-muted-foreground">
            {translate(q ? "crm.mail.list.no_result" : "crm.mail.list.empty")}
          </p>
        ) : page ? (
          <MessageList
            messages={page.items}
            selected={selected}
            openId={openId}
            onOpen={openMessage}
            onToggle={(id) =>
              setSelected((prev) => {
                const next = new Set(prev);
                if (!next.delete(id)) next.add(id);
                return next;
              })
            }
            onToggleAll={(all) =>
              setSelected(
                all ? new Set(page.items.map((m) => m.id)) : new Set(),
              )
            }
          />
        ) : null}
        {page && page.total > 0 ? (
          <div className="mt-auto flex items-center justify-end gap-3 px-4 py-2 border-t text-sm">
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
            <button
              type="button"
              disabled={position === 0}
              onClick={() => {
                setPosition(Math.max(0, position - PAGE_SIZE));
                setSelected(new Set());
              }}
              className="px-2 py-1 rounded hover:bg-muted disabled:opacity-50 outline-none focus-visible:underline"
            >
              {translate("crm.mail.list.previous")}
            </button>
            <button
              type="button"
              disabled={last >= page.total}
              onClick={() => {
                setPosition(position + PAGE_SIZE);
                setSelected(new Set());
              }}
              className="px-2 py-1 rounded hover:bg-muted disabled:opacity-50 outline-none focus-visible:underline"
            >
              {translate("crm.mail.list.next")}
            </button>
          </div>
        ) : null}
      </div>
      {detailOpen && accountId ? (
        <div
          ref={detail}
          role="region"
          aria-label={translate("crm.mail.detail")}
          tabIndex={-1}
          className="w-full md:w-[28rem] lg:w-1/2 shrink-0 md:border-l flex flex-col min-w-0 outline-none focus-within:ring-2 focus-within:ring-inset focus-within:ring-ring"
        >
          <div
            role="group"
            aria-label={translate("crm.mail.detail_actions")}
            className="flex flex-wrap items-center gap-1 px-3 py-2 border-b"
          >
            <button
              type="button"
              onClick={() => {
                // Back lands on the subject of the message that was open.
                returnKey.current = openId
                  ? `message:${openId}`
                  : "compose:new";
                closeDetail();
              }}
              className={`${linkButton} md:hidden`}
            >
              {translate("crm.mail.back")}
            </button>
            {openId && !composing
              ? (
                  [
                    ["reply", "crm.mail_compose.reply"],
                    ["replyAll", "crm.mail_compose.reply_all"],
                    ["forward", "crm.mail_compose.forward"],
                  ] as const
                ).map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    data-focus-key={`compose:${mode}`}
                    onClick={() =>
                      openCompose(
                        composeParam.reply(mode, openId),
                        `compose:${mode}`,
                      )
                    }
                    className={linkButton}
                  >
                    {translate(label)}
                  </button>
                ))
              : null}
          </div>
          <div className="p-4 overflow-auto">
            {composing ? (
              <ComposeHost
                accountId={accountId}
                api={composeApi}
                onDraftSaved={() => void refresh()}
                onSent={() => {
                  // ComposeHost has already dropped `compose` from the address
                  // (same path as Close), so focus returns to the opener.
                  setSent(true);
                  void refresh();
                }}
              />
            ) : openId ? (
              <OpenMessage
                accountId={accountId}
                messageId={openId}
                api={readerApi}
              />
            ) : null}
          </div>
        </div>
      ) : null}
    </Card>
  );
};
