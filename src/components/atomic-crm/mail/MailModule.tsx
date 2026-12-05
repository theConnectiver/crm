import { MOVING_ACTIONS, originsOf, useMailUndo } from "./actions/useMailUndo";
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { ChevronDown } from "lucide-react";
import { useGetIdentity, useTranslate } from "ra-core";
import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { FolderMenu, NewFolderButton } from "./folder-admin/FolderAdmin";
import { useFolderJob } from "./folder-admin/useFolderJob";
import { FolderPane } from "./folders/FolderPane";
import { FolderTree } from "./folders/FolderTree";
import { folderLabel } from "./folders/folderLabel";
import { defaultFolder, flattenFolders } from "./folders/folderTree";
import { ComposeHost } from "./compose/ComposeHost";
import type { ComposeApi } from "./compose/composeApi";
import { composeParam, parseComposeParam } from "./compose/composeParam";
import { ComposeWindow } from "./compose/ComposeWindow";
import {
  filtersToQuery,
  NO_FILTERS,
  type ListFilters,
} from "./list/filterMessages";
import { ListPane, type SortKey } from "./list/ListPane";
import {
  createMailApi,
  type ActionResult,
  type MailApi,
  type MessageAction,
  type MessageQuery,
} from "./mailbox-switch/mailApi";
import { ownAccountId } from "./mailbox-switch/useMailAccounts";
import { OpenMessage } from "./OpenMessage";
import { ReaderActions } from "./reader/ReaderActions";
import type { ReaderApi } from "./reader/readerApi";

const PAGE_SIZE = 50;

const SORTS: Record<SortKey, Pick<MessageQuery, "sort" | "order">> = {
  newest: { sort: "receivedAt", order: "desc" },
  oldest: { sort: "receivedAt", order: "asc" },
  sender: { sort: "from", order: "asc" },
  subject: { sort: "subject", order: "asc" },
  size: { sort: "size", order: "desc" },
};

/** Address parameter naming the message open in the reader (a reload keeps it). */
const MESSAGE_PARAM = "message";

const defaultApi = createMailApi();

const messageOf = (error: unknown): string =>
  error instanceof Error && error.message ? error.message : String(error);

/**
 * Messagerie: three panes separated by rules (folders, list, reading pane) and a
 * floating composer. The server decides which mailbox the user may open;
 * nothing here widens that.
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
  const detailOpen = openId !== null;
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
  // Focus follows the panes (on a phone only one shows at a time). `focusPane`
  // asks to move focus into the reading pane, or the composer, once it shows;
  // `returnKey` names the control (`data-focus-key`) that gets focus back when
  // it closes.
  const root = useRef<HTMLDivElement>(null);
  const detail = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLDivElement>(null);
  const focusPane = useRef(false);
  const returnKey = useRef<string | null>(null);
  const was = useRef({ detailOpen, composing });
  useEffect(() => {
    const before = was.current;
    was.current = { detailOpen, composing };
    if (focusPane.current && (composing || detailOpen)) {
      focusPane.current = false;
      (composing ? composer : detail).current?.focus();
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
    focusPane.current = true;
    returnKey.current = key;
    setParam("compose", value);
  };
  const openMessage = (id: string) => {
    focusPane.current = true;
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
  // The mailbox shown is the signed-in user's own until another is picked;
  // nothing opens before the identity is known, so no other mailbox flashes.
  const { data: identity, isPending: identityPending } = useGetIdentity();
  const accountId =
    chosenAccount ??
    (identityPending ? null : ownAccountId(accounts.data, identity?.id));

  const [chosenFolder, setChosenFolder] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("newest");
  const [position, setPosition] = useState(0);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [filters, setFilters] = useState<ListFilters>(NO_FILTERS);
  const [notice, setNotice] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  // On a phone the folders fold away behind one button so the list comes first.
  const [foldersOpen, setFoldersOpen] = useState(false);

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
  const junk = folders.find((f) => f.role === "junk");

  const messages = useQuery({
    queryKey: [
      "mail",
      accountId,
      "messages",
      { folderId, q, sortKey, position, filters },
    ],
    queryFn: () =>
      api.listMessages(accountId!, {
        // A search covers the whole mailbox; without one, the open folder.
        mailboxId: q ? undefined : folderId,
        q: q || undefined,
        position,
        limit: PAGE_SIZE,
        ...SORTS[sortKey],
        ...filtersToQuery(filters),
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
  const folderJob = useFolderJob(() => void refresh());

  const toolbar = useRef<HTMLDivElement>(null);
  const act = useMutation({
    mutationFn: (input: {
      ids: string[];
      action: MessageAction;
      mailboxId?: string;
    }) => api.act(accountId!, input),
    onSuccess: (result: ActionResult) => {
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
  const undo = useMailUndo({
    moveBack: async (ids, to) => {
      const result = await api.act(accountId!, {
        ids,
        action: "move",
        mailboxId: to,
      });
      void refresh();
      return result;
    },
    destroy: (ids) => act.mutateAsync({ ids, action: "destroy" }),
  });
  const actOnSelection = (action: MessageAction, mailboxId?: string) => {
    const ids = [...selected];
    if (action === "destroy") {
      undo.offerDestroy(ids);
      toolbar.current?.focus();
      setSelected(new Set());
      return;
    }
    const origins = originsOf(ids, messages.data?.items, folderId);
    act.mutate(
      { ids, action, mailboxId },
      {
        onSuccess: (result) => {
          toolbar.current?.focus();
          setSelected(new Set());
          if (MOVING_ACTIONS.has(action))
            undo.offerUndo(action, result.updated, origins);
        },
      },
    );
  };
  const actOnOpen = (
    action: MessageAction,
    leaves: boolean,
    mailboxId?: string,
  ) => {
    const ids = [openId!];
    if (action === "destroy") {
      undo.offerDestroy(ids);
      if (leaves) closeDetail();
      return;
    }
    const origins = originsOf(ids, messages.data?.items, folderId);
    act.mutate(
      { ids, action, mailboxId },
      {
        onSuccess: (result) => {
          if (leaves) closeDetail();
          if (MOVING_ACTIONS.has(action))
            undo.offerUndo(action, result.updated, origins);
        },
      },
    );
  };

  const page = useMemo(
    () =>
      messages.data && undo.hiddenIds.size > 0
        ? {
            ...messages.data,
            items: messages.data.items.filter((m) => !undo.hiddenIds.has(m.id)),
          }
        : messages.data,
    [messages.data, undo.hiddenIds],
  );
  const boxLabels = useMemo(
    () =>
      new Map(folders.map((f) => [f.id, folderLabel(f, translate, folders)])),
    [folders, translate],
  );
  const title = q
    ? translate("crm.mail.list.results", { q })
    : folder
      ? folderLabel(folder, translate, folders)
      : "";
  const summary = q
    ? page
      ? translate("crm.mail.list.range", {
          first: page.items.length > 0 ? page.position + 1 : 0,
          last: page.position + page.items.length,
          total: page.total,
        })
      : ""
    : folder
      ? translate("crm.mail.list.summary", {
          messages: translate("crm.mail.list.messages_count", {
            smart_count: folder.totalEmails,
          }),
          unread: translate("crm.mail.list.unread_count", {
            smart_count: folder.unreadEmails,
          }),
        })
      : "";

  const folderName = folder ? folderLabel(folder, translate, folders) : "";
  // The screen follows the width of its own container (the shell's sidebar
  // takes 232 px of the window): folders inline from @4xl, list and reading
  // pane side by side from @3xl, one pane at a time below.
  return (
    <div className="@container">
      <div
        ref={root}
        className="flex min-h-96 flex-col @3xl:h-[calc(100dvh-4.0625rem)] @4xl:flex-row"
      >
        <h1 className="sr-only">{translate("crm.mail.page_title")}</h1>
        <div
          className={`${detailOpen ? "hidden @4xl:block" : "block"} shrink-0 border-b @4xl:w-56 @4xl:overflow-y-auto @4xl:border-r @4xl:border-b-0`}
        >
          <FolderPane
            accounts={accounts.data ?? []}
            accountId={accountId ?? ""}
            foldersOpen={foldersOpen}
            toggle={
              <button
                type="button"
                aria-expanded={foldersOpen}
                onClick={() => setFoldersOpen((on) => !on)}
                className="flex min-h-11 w-full items-center gap-2 border-y px-4 text-left text-[13px] font-semibold outline-none focus-visible:underline @4xl:hidden"
              >
                <span className="min-w-0 flex-1 truncate">
                  {translate("crm.mail.panes.toggle", { name: folderName })}
                </span>
                <ChevronDown
                  aria-hidden="true"
                  className={`size-4 shrink-0 ${foldersOpen ? "rotate-180" : ""}`}
                />
              </button>
            }
            onAccount={(next) => {
              setChosenAccount(next);
              setChosenFolder(null);
              setQ("");
              setFilters(NO_FILTERS);
              resetView();
              // The open message and composer belong to the previous mailbox.
              returnKey.current = null;
              closeDetail();
            }}
            error={
              foldersQuery.isError
                ? translate("crm.mail.list.error")
                : folderJob.error
            }
            newFolder={
              accountId ? (
                <NewFolderButton
                  api={api}
                  accountId={accountId}
                  run={folderJob.run}
                  busy={folderJob.busy}
                />
              ) : null
            }
          >
            <FolderTree
              folders={folders}
              selectedId={q ? undefined : folderId}
              onSelect={(id) => {
                setChosenFolder(id);
                setQ("");
                resetView();
                setFoldersOpen(false);
              }}
              menu={(f) =>
                accountId ? (
                  <FolderMenu
                    api={api}
                    accountId={accountId}
                    folder={f}
                    run={folderJob.run}
                    busy={folderJob.busy}
                    onDeleted={(id) => {
                      if (id === folderId) setChosenFolder(null);
                      resetView();
                    }}
                  />
                ) : null
              }
            />
          </FolderPane>
        </div>
        <div className="flex min-w-0 flex-1 flex-col @3xl:min-h-0 @3xl:flex-row">
          <section
            aria-label={translate("crm.mail.list.label")}
            className={`${detailOpen ? "hidden @3xl:flex" : "flex"} min-w-0 flex-col @3xl:w-80 @3xl:shrink-0 @3xl:overflow-y-auto @3xl:border-r @4xl:w-auto @4xl:shrink @4xl:flex-[1_1_21rem]`}
          >
            <ListPane
              title={title}
              isSearch={q !== ""}
              folders={folders}
              folderId={folderId}
              page={page}
              error={
                messages.isError
                  ? messages.error
                  : foldersQuery.isError
                    ? foldersQuery.error
                    : null
              }
              pageSize={PAGE_SIZE}
              position={position}
              accountKey={accountId ?? ""}
              q={q}
              filters={filters}
              sortKey={sortKey}
              selected={selected}
              openId={openId}
              notice={notice}
              sent={sent}
              acting={act.isPending}
              toolbarRef={toolbar}
              summary={summary}
              boxName={(m) =>
                q
                  ? (Object.keys(m.mailboxIds)
                      .map((id) => boxLabels.get(id))
                      .find(Boolean) ?? null)
                  : null
              }
              onSearch={(next) => {
                setQ(next);
                resetView();
              }}
              onFilters={(next) => {
                setFilters(next);
                setPosition(0);
                setSelected(new Set());
              }}
              onSort={(key) => {
                setSortKey(key);
                resetView();
              }}
              onPosition={(next) => {
                setPosition(next);
                setSelected(new Set());
              }}
              onToggle={(id) =>
                setSelected((prev) => {
                  const next = new Set(prev);
                  if (!next.delete(id)) next.add(id);
                  return next;
                })
              }
              onToggleAll={(ids) => setSelected(new Set(ids ?? []))}
              onAction={actOnSelection}
              onFlag={(id, flagged) =>
                act.mutate({ ids: [id], action: flagged ? "flag" : "unflag" })
              }
              onOpen={openMessage}
              onCompose={() => openCompose(composeParam.new, "compose:new")}
            />
          </section>
          {detailOpen && accountId ? (
            <div
              ref={detail}
              role="region"
              aria-label={translate("crm.mail.detail")}
              tabIndex={-1}
              className={`flex min-w-0 flex-1 flex-col outline-none @3xl:min-w-[22rem] @3xl:overflow-y-auto @4xl:flex-[2_1_28rem]`}
            >
              <ReaderActions
                accountId={accountId}
                readerApi={readerApi}
                openId={openId}
                junkId={junk && junk.id !== folderId ? junk.id : null}
                inTrash={folder?.role === "trash"}
                disabled={act.isPending}
                onBack={() => {
                  // Back lands on the subject of the message that was open.
                  returnKey.current = openId ? `message:${openId}` : null;
                  closeDetail();
                }}
                onReply={openCompose}
                onAct={actOnOpen}
              />
              <div className="max-w-3xl p-4 @3xl:p-6">
                <OpenMessage
                  accountId={accountId}
                  messageId={openId}
                  api={readerApi}
                />
              </div>
            </div>
          ) : (
            <div
              aria-label={translate("crm.mail.panes.reading")}
              className="hidden min-w-0 flex-1 items-center justify-center p-10 text-[13px] text-muted-foreground @3xl:flex @4xl:flex-[2_1_28rem]"
            >
              {translate("crm.mail.panes.reading_empty")}
            </div>
          )}
        </div>
        {composing && accountId ? (
          <ComposeWindow windowRef={composer}>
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
          </ComposeWindow>
        ) : null}
      </div>
    </div>
  );
};
