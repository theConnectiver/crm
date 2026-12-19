import { MOVING_ACTIONS, originsOf, useMailUndo } from "./actions/useMailUndo";
import { toast } from "sonner";
import type { MailDragPayload } from "./dragPayload";
import {
  keepPreviousData,
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useGetIdentity, useTranslate } from "ra-core";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { useSearchParams } from "react-router";
import { ActionGlyph } from "../misc/IconAction";
import { useIsMobile } from "@/hooks/use-mobile";
import { CSPProvider } from "@base-ui/react/csp-provider";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { ColumnResizeHandle } from "../misc/ColumnResizeHandle";
import { useNarrowContainer } from "../contacts/useNarrowContainer";
import { useElementWidth } from "./useElementWidth";
import { READING_PANE_MIN_WIDTH, usePaneWidths } from "./usePaneWidths";
import { FolderMenu, NewFolderButton } from "./folder-admin/FolderAdmin";
import { useFolderJob } from "./folder-admin/useFolderJob";
import { AccountsNav } from "./folders/AccountsNav";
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
  type Mailbox,
  type MessageAction,
  type MessagePage,
  type MessageQuery,
} from "./mailbox-switch/mailApi";
import { ownAccountId } from "./mailbox-switch/useMailAccounts";
import { OpenMessage } from "./OpenMessage";
import { ReaderActions } from "./reader/ReaderActions";
import type { ReaderApi } from "./reader/readerApi";

const PAGE_SIZE = 50;
/** The merged inbox endpoint refuses positions past this (server limit). */
const UNIFIED_MAX_POSITION = 1000;

// The page CSP lets a <style> run only with the nonce of the response.
const cspNonce = () =>
  document.querySelector<HTMLStyleElement>("style[nonce]")?.nonce || undefined;

const SORTS: Record<SortKey, Pick<MessageQuery, "sort" | "order">> = {
  newest: { sort: "receivedAt", order: "desc" },
  oldest: { sort: "receivedAt", order: "asc" },
  sender: { sort: "from", order: "asc" },
  subject: { sort: "subject", order: "asc" },
  size: { sort: "size", order: "desc" },
};

/** Address parameter naming the message open in the reader (a reload keeps it). */
const MESSAGE_PARAM = "message";
/** Account of the open message, written when it was opened from the unified inbox. */
const ACCOUNT_PARAM = "account";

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
  const composeStart = parseComposeParam(params.get("compose"));
  const composing = composeStart !== null;
  const detailOpen = openId !== null;
  const isMobile = useIsMobile();
  // A reply to the open message is written under it from 768 px up; a phone
  // keeps the full-screen window.
  const inlineReply =
    composeStart?.kind === "reply" &&
    openId !== null &&
    composeStart.emailId === openId &&
    !isMobile;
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
    const owner = unifiedShown
      ? messages.data?.items.find((m) => m.id === id)?.accountId
      : undefined;
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      next.set(MESSAGE_PARAM, id);
      if (owner) next.set(ACCOUNT_PARAM, owner);
      else next.delete(ACCOUNT_PARAM);
      next.delete("compose");
      return next;
    });
  };
  const closeDetail = () =>
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        next.delete(MESSAGE_PARAM);
        next.delete(ACCOUNT_PARAM);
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
  const baseAccountId =
    chosenAccount ??
    (identityPending ? null : ownAccountId(accounts.data, identity?.id));
  const [unified, setUnified] = useState(false);
  const [q, setQ] = useState("");
  // The merged inbox lists every account; a search stays on one mailbox.
  const unifiedShown = unified && q === "";
  const openAccount = params.get(ACCOUNT_PARAM);
  // A message link names its account: it wins whenever it matches a known one,
  // so a reload or a pasted link opens the right mailbox.
  const accountId =
    openAccount && accounts.data?.some((a) => a.accountId === openAccount)
      ? openAccount
      : baseAccountId;

  const [chosenFolder, setChosenFolder] = useState<string | null>(null);
  const [sortKey, setSortKey] = useState<SortKey>("newest");
  const [position, setPosition] = useState(0);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [filters, setFilters] = useState<ListFilters>(NO_FILTERS);
  const [refreshing, setRefreshing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  // From three panes up the folders sit left of the list and one icon folds
  // them away; below that they open from a drawer, so the list comes first.
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const [rootEl, setRootEl] = useState<HTMLDivElement | null>(null);
  const [listEl, setListEl] = useState<HTMLElement | null>(null);
  const rootWidth = useElementWidth(rootEl);
  const listWidth = useElementWidth(listEl);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [foldersFolded, setFoldersFolded] = useState(false);
  // The folders and list widths are the user's: the three panes sit side by
  // side from the width they need, so resizing never squeezes the reading pane.
  const wanted = usePaneWidths(rootWidth, true);
  const narrow = useNarrowContainer(
    container,
    wanted.foldersWanted + wanted.listWanted + READING_PANE_MIN_WIDTH,
  );
  const inline = container !== null && !narrow;
  const panes = usePaneWidths(rootWidth, inline && !foldersFolded);

  // One folder list per account, fetched once and cached: the sidebar shows them all.
  const allFolders = useQueries({
    queries: (accounts.data ?? []).map((a) => ({
      queryKey: ["mail", a.accountId, "folders"],
      queryFn: () => api.listMailboxes(a.accountId),
      staleTime: 60_000,
      retry: false,
    })),
  });
  // The open account's folders come from the same single query as the sidebar.
  const foldersQuery = allFolders[
    (accounts.data ?? []).findIndex((a) => a.accountId === accountId)
  ] ?? { data: undefined, isError: false, error: null };
  const folderStates = Object.fromEntries(
    (accounts.data ?? []).map((a, i) => [
      a.accountId,
      {
        isError: allFolders[i]?.isError ?? false,
        retry: () => void allFolders[i]?.refetch(),
      },
    ]),
  );
  const foldersByAccount = Object.fromEntries(
    (accounts.data ?? []).map((a, i) => [a.accountId, allFolders[i]?.data]),
  );
  const unifiedUnread = (accounts.data ?? []).reduce(
    (n, a) =>
      n +
      (foldersByAccount[a.accountId]?.find((b) => b.role === "inbox")
        ?.unreadEmails ?? 0),
    0,
  );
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
    queryKey: unifiedShown
      ? [
          "mail",
          "unified",
          "messages",
          { position, unread: filters.unreadOnly },
        ]
      : [
          "mail",
          accountId,
          "messages",
          { folderId, q, sortKey, position, filters },
        ],
    queryFn: () =>
      unifiedShown
        ? api.listUnified({
            position,
            limit: PAGE_SIZE,
            unread: filters.unreadOnly || undefined,
          })
        : api.listMessages(accountId!, {
            // A search covers the whole mailbox; without one, the open folder.
            mailboxId: q ? undefined : folderId,
            q: q || undefined,
            position,
            limit: PAGE_SIZE,
            ...SORTS[sortKey],
            ...filtersToQuery(filters),
          }),
    enabled:
      unifiedShown ||
      (accountId !== null && (q !== "" || folderId !== undefined)),
    placeholderData: keepPreviousData,
    // An unavailable account is retried by the user, never in a storm.
    retry: false,
  });

  // Outside the merged inbox only the open mailbox reloads, plus every
  // account's folders so the unread counts of the others stay current.
  const refresh = () =>
    unified
      ? client.invalidateQueries({ queryKey: ["mail"] })
      : Promise.all([
          client.invalidateQueries({ queryKey: ["mail", accountId] }),
          ...(accounts.data ?? []).map((a) =>
            client.invalidateQueries({
              queryKey: ["mail", a.accountId, "folders"],
            }),
          ),
        ]);
  // The account a message of the open list belongs to (the unified list mixes accounts).
  const accountOf = (id: string): string =>
    (unifiedShown
      ? messages.data?.items.find((m) => m.id === id)?.accountId
      : undefined) ?? accountId!;
  const resetView = () => {
    setPosition(0);
    setSelected(new Set());
    setNotice(null);
    setSent(false);
  };
  const folderJob = useFolderJob(() => void refresh());

  const toolbar = useRef<HTMLDivElement>(null);
  const act = useMutation({
    mutationFn: async (input: {
      ids: string[];
      action: MessageAction;
      mailboxId?: string;
    }): Promise<ActionResult> => {
      const groups = new Map<string, string[]>();
      for (const id of input.ids) {
        const owner = accountOf(id);
        groups.set(owner, [...(groups.get(owner) ?? []), id]);
      }
      const results = await Promise.all(
        [...groups].map(([owner, ids]) => api.act(owner, { ...input, ids })),
      );
      return {
        updated: results.flatMap((r) => r.updated),
        failed: results.flatMap((r) => r.failed),
      };
    },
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
  // Opening a message reads it: the list, the folder counts and the home tile
  // follow at once, and an error puts everything back.
  const listKey = ["mail", accountId, "messages"];
  const foldersKey = ["mail", accountId, "folders"];
  const openRead = useMutation({
    mutationFn: (ids: string[]) =>
      api.act(accountId!, { ids, action: "markRead" }),
    onMutate: async (ids: string[]) => {
      await client.cancelQueries({ queryKey: listKey });
      const lists = client.getQueriesData<MessagePage>({ queryKey: listKey });
      const folderSnapshot = client.getQueryData<Mailbox[]>(foldersKey);
      const dropped: Record<string, number> = {};
      for (const [, page] of lists)
        for (const m of page?.items ?? [])
          if (ids.includes(m.id) && !m.keywords.$seen)
            for (const box of Object.keys(m.mailboxIds))
              dropped[box] = (dropped[box] ?? 0) + 1;
      for (const [key, page] of lists)
        if (page)
          client.setQueryData<MessagePage>(key, {
            ...page,
            items: page.items.map((m) =>
              ids.includes(m.id)
                ? { ...m, keywords: { ...m.keywords, $seen: true } }
                : m,
            ),
          });
      client.setQueryData<Mailbox[]>(foldersKey, (boxes) =>
        boxes?.map((b) => ({
          ...b,
          unreadEmails: Math.max(0, b.unreadEmails - (dropped[b.id] ?? 0)),
        })),
      );
      return { lists, folderSnapshot };
    },
    onError: (error, _ids, context) => {
      for (const [key, data] of context?.lists ?? [])
        client.setQueryData(key, data);
      client.setQueryData(foldersKey, context?.folderSnapshot);
      setNotice(messageOf(error));
    },
    onSettled: () => void refresh(),
  });
  const readOnOpen = useCallback(
    (ids: string[]) => openRead.mutate(ids),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [accountId],
  );
  const undo = useMailUndo({
    moveBack: async (ids, to) => {
      const result = await api.act(accountOf(ids[0]!), {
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
  const dropMail = (
    targetAccount: string,
    folder: Mailbox,
    payload: MailDragPayload,
  ) => {
    if (payload.accountId !== targetAccount) {
      toast.error(translate("crm.mail.drop.other_account"));
      return;
    }
    const origins = originsOf(
      payload.messages.map((m) => m.id),
      messages.data?.items,
      folderId,
    );
    const ids = payload.messages
      .map((m) => m.id)
      .filter((id) => origins[id] !== folder.id);
    if (ids.length === 0) return;
    const action: MessageAction =
      folder.role === "archive" ? "archive" : "move";
    act.mutate(
      { ids, action, mailboxId: action === "move" ? folder.id : undefined },
      {
        onSuccess: (result) => {
          setSelected(new Set());
          undo.offerUndo(action, result.updated, origins);
        },
        onError: () => toast.error(translate("crm.mail.drop.failed")),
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
    : unifiedShown
      ? translate("crm.mail.panes.unified")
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
    : unifiedShown
      ? translate("crm.mail.list.unread_count", { smart_count: unifiedUnread })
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
  const folderPane = (
    <AccountsNav
      onDropMail={dropMail}
      accounts={accounts.data ?? []}
      folders={foldersByAccount}
      folderStates={folderStates}
      activeAccountId={accountId}
      activeFolderId={q ? undefined : folderId}
      unifiedActive={unified && !q}
      unifiedUnread={unifiedUnread}
      onUnified={() => {
        setUnified(true);
        setChosenFolder(null);
        setQ("");
        setFilters(NO_FILTERS);
        resetView();
        setDrawerOpen(false);
        returnKey.current = null;
        closeDetail();
      }}
      onSelect={(account, id) => {
        const switching = account !== accountId || unified;
        setUnified(false);
        setChosenAccount(account);
        setChosenFolder(id);
        setQ("");
        resetView();
        setDrawerOpen(false);
        if (switching) {
          // The open message and composer belong to the previous mailbox.
          returnKey.current = null;
          closeDetail();
        }
      }}
      error={
        foldersQuery.isError
          ? translate("crm.mail.list.error")
          : folderJob.error
      }
      sectionActions={(id) => (
        <NewFolderButton
          api={api}
          accountId={id}
          run={folderJob.run}
          busy={folderJob.busy}
        />
      )}
      folderMenu={(id, f) => (
        <FolderMenu
          api={api}
          accountId={id}
          folder={f}
          run={folderJob.run}
          busy={folderJob.busy}
          onDeleted={(deleted) => {
            if (deleted === folderId) setChosenFolder(null);
            resetView();
          }}
        />
      )}
    />
  );
  // The screen follows the width of its own container (the shell's sidebar
  // takes 232 px of the window): folders inline from 1068 px (288 + 340 + 440),
  // list and reading pane side by side from 840 px (340 + 440), one pane at a
  // time below.
  // Base UI's scroll lock injects a <style>; the page CSP refuses it unless it
  // carries the nonce of the shell's own <style> (same as DealListContent).
  const composeHost = accountId ? (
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
  ) : null;

  return (
    <CSPProvider nonce={cspNonce()}>
      <div
        ref={setContainer}
        className="@container px-2 pb-2 @[52.5rem]:px-4 @[52.5rem]:pb-4"
      >
        <div
          ref={(el) => {
            root.current = el;
            setRootEl(el);
          }}
          className={`flex min-h-96 ${detailOpen ? "max-md:min-h-[calc(100dvh-var(--top-bar-height)-var(--tab-bar-height))]" : "max-md:min-h-[calc(100dvh-var(--top-bar-height)-var(--tab-bar-height)-1.5rem)]"} ${inline ? "flex-row" : "flex-col"} overflow-clip rounded-2xl border border-border/60 bg-card shadow-xs @[52.5rem]:h-[calc(100dvh-var(--desktop-top-bar-height)-2rem)]`}
        >
          <h1 className="sr-only">{translate("crm.mail.page_title")}</h1>
          {inline && !foldersFolded ? (
            <div
              style={{ width: panes.folders }}
              className="shrink-0 overflow-y-auto border-r bg-sidebar/60"
            >
              {folderPane}
            </div>
          ) : null}
          {inline && !foldersFolded ? (
            <div className="relative w-0 shrink-0">
              <ColumnResizeHandle
                messageKey="crm.mail.panes.resize"
                label={translate("crm.mail.panes.folders")}
                width={panes.folders}
                min={panes.foldersMin}
                max={panes.foldersMax}
                onResize={panes.setFolders}
                onAuto={panes.resetFolders}
              />
            </div>
          ) : null}
          <Sheet open={!inline && drawerOpen} onOpenChange={setDrawerOpen}>
            <SheetContent
              side="left"
              showCloseButton={false}
              className="gap-0 overflow-y-auto pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] data-[side=left]:w-72"
            >
              <SheetTitle className="sr-only">
                {translate("crm.mail.panes.navigation")}
              </SheetTitle>
              {folderPane}
            </SheetContent>
          </Sheet>
          <div className="flex min-w-0 flex-1 flex-col @[52.5rem]:min-h-0 @[52.5rem]:flex-row">
            <section
              ref={setListEl}
              aria-label={translate("crm.mail.list.label")}
              style={
                panes.list === undefined
                  ? undefined
                  : ({ "--list-width": `${panes.list}px` } as CSSProperties)
              }
              className={`${detailOpen ? "hidden @[52.5rem]:flex" : "flex"} min-w-0 flex-col @[52.5rem]:min-w-[21.25rem] ${panes.list === undefined ? "@[52.5rem]:flex-[1_1_21.25rem]" : "@[52.5rem]:flex-[0_0_var(--list-width)]"} @[52.5rem]:overflow-y-auto @[52.5rem]:border-r`}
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
                maxPosition={unifiedShown ? UNIFIED_MAX_POSITION : undefined}
                position={position}
                accountKey={unifiedShown ? "unified" : (accountId ?? "")}
                accountOf={unifiedShown ? accountOf : undefined}
                refreshing={refreshing}
                onRefresh={() => {
                  setRefreshing(true);
                  void refresh().finally(() => setRefreshing(false));
                }}
                onRowAction={(id, action) => act.mutate({ ids: [id], action })}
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
                  unifiedShown
                    ? (accounts.data?.find((a) => a.accountId === m.accountId)
                        ?.email ?? null)
                    : q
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
                foldersLabel={translate("crm.mail.panes.toggle", {
                  name: folderName,
                })}
                foldersExpanded={inline ? !foldersFolded : drawerOpen}
                onFolders={() =>
                  inline ? setFoldersFolded((on) => !on) : setDrawerOpen(true)
                }
                onOpen={openMessage}
                onCompose={() => openCompose(composeParam.new, "compose:new")}
              />
            </section>
            <div className="relative hidden w-0 shrink-0 @[52.5rem]:block">
              <ColumnResizeHandle
                messageKey="crm.mail.panes.resize"
                label={translate("crm.mail.list.label")}
                width={panes.list ?? listWidth}
                min={panes.listMin}
                max={panes.listMax}
                onResize={panes.setList}
                onAuto={panes.resetList}
              />
            </div>
            {detailOpen && accountId ? (
              <div
                ref={detail}
                role="region"
                aria-label={translate("crm.mail.detail")}
                tabIndex={-1}
                className="flex min-w-0 flex-1 flex-col outline-none @[52.5rem]:min-w-[27.5rem] @[52.5rem]:flex-[2_1_27.5rem] @[52.5rem]:overflow-y-auto"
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
                <div className="w-full max-w-3xl flex-1 p-4 @3xl:p-8">
                  <OpenMessage
                    accountId={accountId}
                    messageId={openId}
                    onOpenRead={readOnOpen}
                    isRead={(id) =>
                      !!messages.data?.items.find((m) => m.id === id)?.keywords
                        .$seen
                    }
                    api={readerApi}
                    reply={
                      inlineReply && composeHost ? (
                        <div
                          ref={composer}
                          tabIndex={-1}
                          role="region"
                          aria-label={translate("crm.mail_compose.title")}
                          className="outline-none"
                        >
                          {composeHost}
                        </div>
                      ) : undefined
                    }
                  />
                </div>
              </div>
            ) : (
              <div
                aria-label={translate("crm.mail.panes.reading")}
                className="hidden min-w-0 flex-1 flex-col items-center justify-center gap-3 p-10 text-center @[52.5rem]:flex @[52.5rem]:min-w-[27.5rem] @[52.5rem]:flex-[2_1_27.5rem]"
              >
                <span className="flex size-12 items-center justify-center rounded-2xl bg-brand-soft text-brand-strong">
                  <ActionGlyph action="markRead" className="size-6" />
                </span>
                <p className="max-w-xs text-base font-medium text-pretty">
                  {translate("crm.mail.panes.reading_empty")}
                </p>
              </div>
            )}
          </div>
          {composing && accountId && !inlineReply ? (
            <ComposeWindow windowRef={composer}>{composeHost}</ComposeWindow>
          ) : null}
        </div>
      </div>
    </CSPProvider>
  );
};
