import { useQuery } from "@tanstack/react-query";
import { ChevronDown, History, Search, XIcon } from "lucide-react";
import {
  useDataProvider,
  useDebouncedEvent,
  useGetIdentity,
  useTranslate,
} from "ra-core";
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { useLocation, useNavigate } from "react-router";

import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Dialog,
  DialogContent,
  DialogClose,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerTitle,
  DrawerVirtualKeyboardProvider,
} from "@/components/ui/drawer";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "@/lib/utils";

import { useTouchTip } from "../misc/IconAction";
import type { CrmDataProvider } from "../providers/types";
import type { SearchResourceName, SearchResult } from "../types";
import {
  type RecentSearchRecord,
  type SearchResourceDescriptor,
  DESKTOP_SEARCH_RESOURCES,
  MOBILE_SEARCH_RESOURCES,
  SEARCH_RESOURCES,
  addRecentSearchRecord,
  getRecentSearchRecords,
  getSearchResultUrl,
  getSearchTerms,
  getSnippet,
  highlight,
} from "./searchModel";
import {
  messagingResults,
  type MessagingSearchProvider,
} from "./messagingSearch";
import { usePaletteShortcut } from "./usePaletteShortcut";
import { useIsSuperAdmin } from "../admin/useIsSuperAdmin";
import { useCanRead } from "../layout/useCanRead";
import { paletteActions, type PaletteAction } from "../layout/paletteActions";
import { paletteDestinations } from "../layout/paletteDestinations";
import { TaskCreateSheet } from "../tasks/TaskCreateSheet";

/**
 * Opens the global search dialog. `variant="icon"` renders the compact
 * icon-only trigger used on mobile; the default renders an input-like trigger
 * for the desktop app bar.
 */
export const GlobalSearchButton = ({
  variant = "labelled",
}: {
  variant?: "labelled" | "icon";
}) => {
  const translate = useTranslate();
  const [open, setOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  // What had the focus before the palette opened: it gets the focus back on
  // close.
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const rememberFocus = () => {
    returnFocusRef.current =
      document.activeElement instanceof HTMLElement &&
      document.activeElement !== document.body
        ? document.activeElement
        : null;
  };
  const changeOpen = (next: boolean) => {
    if (next) {
      rememberFocus();
    }
    setOpen(next);
    if (!next) {
      const target = returnFocusRef.current;
      // after the dialog has unmounted and released its focus trap
      window.setTimeout(() => {
        // Not when the chosen result already moved the focus elsewhere (the
        // Agenda focuses a found event): that focus is the one to keep.
        const active = document.activeElement;
        const free = !active || active === document.body;
        if (free && target?.isConnected) {
          target.focus({ preventScroll: true });
        }
      }, 0);
    }
  };

  // iOS only opens the virtual keyboard for a focus made during the tap
  // itself, while Base UI focuses the dialog a frame later: render it now and
  // focus its input before the click handler returns. Without preventScroll,
  // iOS scrolls the mobile drawer, still sliding in from below the screen, to
  // bring the input into view, pushing it off the top.
  const openDialog = () => {
    rememberFocus();
    flushSync(() => setOpen(true));
    inputRef.current?.focus({ preventScroll: true });
  };

  usePaletteShortcut(() => {
    if (open) {
      inputRef.current?.focus({ preventScroll: true });
    } else {
      openDialog();
    }
  });

  return (
    <>
      {variant === "icon" ? (
        <SearchIconButton
          label={translate("crm.search.title")}
          onClick={openDialog}
        />
      ) : (
        // The command field of the top bar: it looks like a field, the real
        // input lives in the palette it opens.
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="outline"
                onClick={openDialog}
                aria-label={translate("crm.search.title")}
                aria-keyshortcuts="Control+K Meta+K"
                className="h-10 min-w-0 flex-1 justify-start rounded-lg bg-card px-3 font-normal text-muted-foreground shadow-xs hover:bg-card hover:text-foreground hover:shadow-sm max-md:h-11"
              />
            }
          >
            <Search />
            <span className="flex-1 truncate text-left">
              {translate("crm.shell.command")}
            </span>
          </TooltipTrigger>
          <TooltipContent>
            {translate("crm.search.shortcut_hint")}
          </TooltipContent>
        </Tooltip>
      )}
      <GlobalSearchDialog
        open={open}
        onOpenChange={changeOpen}
        inputRef={inputRef}
      />
    </>
  );
};

/**
 * The search icon of the phone top bar: 44 px, its name as tooltip (long press
 * on touch). Its icon (the magnifier) is the one of the search field, which
 * the action registry leaves to the fields that draw it.
 */
const SearchIconButton = ({
  label,
  onClick,
}: {
  label: string;
  onClick: () => void;
}) => {
  const tip = useTouchTip();
  return (
    <Tooltip open={tip.open} onOpenChange={tip.onOpenChange}>
      <TooltipTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={label}
            className="size-11 shrink-0"
            onClick={() => {
              if (!tip.consumed()) onClick();
            }}
            {...tip.handlers}
          />
        }
      >
        <Search aria-hidden="true" className="size-5" />
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
};

const MIN_SEARCH_LENGTH = 2;
const DEBOUNCE_MS = 300;
const MAX_RESULTS_PER_RESOURCE = 10;
const MAX_MESSAGING_RESULTS = 10;
// Results shown per group until the user asks for more, so a busy group does
// not push the others out of view.
const GROUP_PREVIEW_SIZE = 3;

/**
 * Run the global search for an already debounced search term.
 *
 * Stays idle until the term reaches MIN_SEARCH_LENGTH, so opening the dialog
 * does not fire a request. `resources` restricts the query server-side to the
 * resources the current layout can actually link to. The row cap applies to
 * each resource, so every group shows its own newest matches.
 */
const useGlobalSearch = (
  debouncedQuery: string,
  resources: readonly SearchResourceName[],
) => {
  const dataProvider = useDataProvider<CrmDataProvider>();
  const isEnabled = debouncedQuery.length >= MIN_SEARCH_LENGTH;

  const { data, isPending, error } = useQuery({
    queryKey: ["globalSearch", debouncedQuery, resources],
    queryFn: () =>
      dataProvider.globalSearch(
        debouncedQuery,
        resources,
        MAX_RESULTS_PER_RESOURCE,
      ),
    enabled: isEnabled,
    meta: { persist: false },
    // offlineFirst (the app default) pauses a failed search while offline,
    // leaving the dialog loading forever instead of reporting the error
    networkMode: "always",
  });

  // The user's own mails and events, from providers that have them. A failure
  // here only leaves those groups out: the records still show.
  const searchMessaging = (dataProvider as MessagingSearchProvider)
    .searchMessaging;
  const messaging = useQuery({
    queryKey: ["globalSearch", "messaging", debouncedQuery],
    queryFn: () => searchMessaging!(debouncedQuery, MAX_MESSAGING_RESULTS),
    enabled: isEnabled && !!searchMessaging,
    meta: { persist: false },
    networkMode: "always",
    retry: false,
  });

  return {
    // on an expired session, ra-core logs out and resolves with { data: {} }
    results: [
      ...(isEnabled && Array.isArray(data) ? data : []),
      ...(isEnabled && messaging.data ? messagingResults(messaging.data) : []),
    ],
    isPending:
      isEnabled && (isPending || (!!searchMessaging && messaging.isPending)),
    error,
  };
};

type LinkedResult = { result: SearchResult; url: string };

// A title-line excerpt must keep the match on screen, so less lead-in text.
const TITLE_SNIPPET_RADIUS = 25;

const Highlighted = ({ text, terms }: { text: string; terms: string[] }) =>
  highlight(text, terms).map((part, index) =>
    part.isMatch ? (
      <mark
        key={index}
        className="rounded-sm bg-yellow-200 text-inherit dark:bg-yellow-400/30"
      >
        {part.text}
      </mark>
    ) : (
      part.text
    ),
  );

/** Creation shortcuts, filtered on what is typed, above the destinations. */
const ActionsGroup = ({
  query,
  onSelect,
}: {
  query: string;
  onSelect: (action: PaletteAction) => void;
}) => {
  const translate = useTranslate();
  const actions = paletteActions(query, (key) => translate(key));
  if (actions.length === 0) {
    return null;
  }
  return (
    <CommandGroup
      heading={translate("crm.shell.actions")}
      className="[&_[cmdk-group-heading]]:text-sm"
    >
      {actions.map((action) => {
        const { id, labelKey, icon: Icon } = action;
        return (
          <CommandItem
            key={id}
            value={`action.${id}`}
            onSelect={() => onSelect(action)}
            className="text-base"
          >
            <Icon className="shrink-0" />
            {translate(labelKey)}
          </CommandItem>
        );
      })}
    </CommandGroup>
  );
};

/** The records opened from the palette, shown before the user types. */
const RecentRecordsGroup = ({
  records,
  onSelect,
  fallback,
}: {
  records: readonly RecentSearchRecord[];
  onSelect: (record: RecentSearchRecord) => void;
  fallback: ReactNode;
}) => {
  const translate = useTranslate();
  if (records.length === 0) {
    return <>{fallback}</>;
  }
  return (
    <CommandGroup
      heading={translate("crm.search.recent_records")}
      className="[&_[cmdk-group-heading]]:text-sm"
    >
      {records.map((record) => (
        <CommandItem
          key={record.key}
          value={`recent.${record.key}`}
          onSelect={() => onSelect(record)}
          className="text-base"
        >
          <History className="shrink-0" />
          <span className="truncate">
            {record.title || translate("crm.search.untitled_result")}
          </span>
          {record.subtitle ? (
            <span className="ml-auto shrink-0 text-sm text-muted-foreground">
              {record.subtitle}
            </span>
          ) : null}
        </CommandItem>
      ))}
    </CommandGroup>
  );
};

/**
 * The screens one can jump to, filtered on what is typed (all of them while the
 * field is empty). A component of its own, so the super-admin lookup only runs
 * while the palette is open.
 */
const GoToGroup = ({
  query,
  onSelect,
}: {
  query: string;
  onSelect: (url: string) => void;
}) => {
  const translate = useTranslate();
  const isSuperAdmin = useIsSuperAdmin();
  const canRead = useCanRead();
  const destinations = paletteDestinations(
    query,
    isSuperAdmin,
    (key) => translate(key),
    canRead,
  );
  if (destinations.length === 0) {
    return null;
  }
  return (
    <CommandGroup
      heading={translate("crm.shell.go_to")}
      className="[&_[cmdk-group-heading]]:text-sm"
    >
      {destinations.map(({ id, labelKey, to, icon: Icon }) => (
        <CommandItem
          key={id}
          value={`go.${id}`}
          onSelect={() => onSelect(to)}
          className="text-base"
        >
          <Icon className="shrink-0" />
          {translate(labelKey)}
        </CommandItem>
      ))}
    </CommandGroup>
  );
};

export const GlobalSearchDialog = ({
  open,
  onOpenChange,
  inputRef,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  inputRef?: RefObject<HTMLInputElement | null>;
}) => {
  const translate = useTranslate();
  const navigate = useNavigate();
  const location = useLocation();
  const { data: identity } = useGetIdentity();
  const userId = identity?.id;
  const from = `${location.pathname}${location.search}`;
  const isMobile = useIsMobile();
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [taskOpen, setTaskOpen] = useState(false);
  const [recentRecords, setRecentRecords] = useState<RecentSearchRecord[]>([]);
  const [expandedGroups, setExpandedGroups] = useState<
    ReadonlySet<SearchResourceDescriptor["name"]>
  >(new Set());
  const updateDebouncedQuery = useDebouncedEvent(
    setDebouncedQuery,
    DEBOUNCE_MS,
  );
  const { results, isPending, error } = useGlobalSearch(
    debouncedQuery,
    isMobile ? MOBILE_SEARCH_RESOURCES : DESKTOP_SEARCH_RESOURCES,
  );

  // Resources are already scoped to this layout server-side; this only drops
  // the rare row whose parent record is missing.
  const linkedResults = useMemo(
    () =>
      results.reduce<LinkedResult[]>((acc, result) => {
        const url = getSearchResultUrl(result, isMobile, from);
        return url ? [...acc, { result, url }] : acc;
      }, []),
    [results, isMobile, from],
  );

  // Read once the host has mounted: a test harness clears localStorage on
  // mount, and reading during render would keep the previous run's records.
  useEffect(() => {
    if (!open || query.trim() !== "") {
      setRecentRecords([]);
      return;
    }
    const timer = window.setTimeout(
      () => setRecentRecords(getRecentSearchRecords(userId)),
      0,
    );
    return () => window.clearTimeout(timer);
  }, [open, query, userId]);

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      setQuery("");
      setDebouncedQuery("");
      setExpandedGroups(new Set());
      // replaces an update still pending from the last keystroke
      updateDebouncedQuery("");
    }
    onOpenChange(nextOpen);
  };

  const handleSelect = (url: string, result?: SearchResult) => {
    if (result) {
      addRecentSearchRecord(userId, {
        key: `${result.resource}.${result.record_id}`,
        // No `from`: the record can be opened again from any screen.
        url: getSearchResultUrl(result, isMobile) ?? url,
        title: result.title ?? "",
        subtitle: result.subtitle ?? undefined,
      });
    }
    handleOpenChange(false);
    navigate(url);
  };

  const handleActionSelect = (action: PaletteAction) => {
    // Tasks have no create route: the top bar opens their sheet, so do the same.
    if (action.id === "new_task") {
      handleOpenChange(false);
      setTaskOpen(true);
      return;
    }
    handleSelect(action.to);
  };

  const handleRecentSelect = (record: RecentSearchRecord) => {
    addRecentSearchRecord(userId, {
      key: record.key,
      url: record.url,
      title: record.title,
      subtitle: record.subtitle,
    });
    handleSelect(record.url);
  };

  const isTooShort = debouncedQuery.length < MIN_SEARCH_LENGTH;
  const terms = useMemo(() => getSearchTerms(debouncedQuery), [debouncedQuery]);

  const hint = (
    <div className="px-4 py-6 text-center text-sm text-muted-foreground">
      {translate("crm.search.hint", { min: MIN_SEARCH_LENGTH })}
    </div>
  );

  const searchInput = (
    <CommandInput
      ref={inputRef}
      placeholder={translate("crm.shell.search_placeholder")}
      aria-label={translate("crm.search.title")}
      value={query}
      onValueChange={(value) => {
        setQuery(value);
        setExpandedGroups(new Set());
        updateDebouncedQuery(value.trim());
      }}
      // fills the field, so the whole field is the touch target (the -my-px
      // takes back the 1 px border of the 44 px group on a phone)
      className={cn("text-base", isMobile ? "-my-px h-11" : "h-full")}
    />
  );

  // results come from the server, already filtered; same look as shadcn's
  // CommandDialog, which this composes from Dialog and Command itself to
  // control the layout and filtering
  const command = (
    <Command
      shouldFilter={false}
      className={cn(
        "[&_[cmdk-group-heading]]:text-muted-foreground [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group]]:px-2 [&_[cmdk-group]:not([hidden])_~[cmdk-group]]:pt-0 [&_[cmdk-input-wrapper]_svg]:h-5 [&_[cmdk-input-wrapper]_svg]:w-5 [&_[cmdk-item]]:px-2 [&_[cmdk-item]]:py-3 [&_[cmdk-item]_svg]:h-5 [&_[cmdk-item]_svg]:w-5",
        isMobile
          ? // cmdk preselects the first item for the Enter key, which a phone
            // lacks: highlight an item only while it is touched
            "[&_[cmdk-item][data-selected=true]]:bg-transparent! [&_[cmdk-item]:active]:bg-muted!"
          : "**:data-[slot=command-input-wrapper]:h-12 [&_[cmdk-input]]:h-12",
      )}
    >
      {/* On a phone, a taller input sits next to the close button rather
              than under it, both centered on the same row. */}
      {isMobile ? (
        <div className="flex items-center gap-1 py-2 pl-2 pr-1 *:data-[slot=command-input-wrapper]:flex-1 *:data-[slot=command-input-wrapper]:p-0 **:data-[slot=input-group]:h-11!">
          {searchInput}
          <DrawerClose render={<Button variant="ghost" size="icon-lg" />}>
            <XIcon className="size-5" />
            <span className="sr-only">
              {translate("crm.shell.close_search")}
            </span>
          </DrawerClose>
        </div>
      ) : (
        <div className="flex items-center gap-1 pr-2 *:data-[slot=command-input-wrapper]:flex-1">
          {searchInput}
          <DialogClose render={<Button variant="ghost" size="icon" />}>
            <XIcon />
            <span className="sr-only">
              {translate("crm.shell.close_search")}
            </span>
          </DialogClose>
        </div>
      )}
      <CommandList
        className={cn(
          "overflow-x-hidden overscroll-contain",
          isMobile ? "max-h-none min-h-0 flex-1" : "max-h-[60vh]",
        )}
        // As in native iOS search, dragging the results closes the
        // keyboard, so the whole list shows.
        onTouchStart={
          isMobile
            ? () => (document.activeElement as HTMLElement | null)?.blur()
            : undefined
        }
      >
        <ActionsGroup query={query} onSelect={handleActionSelect} />
        <GoToGroup query={query} onSelect={handleSelect} />
        {query.trim() === "" ? (
          <RecentRecordsGroup
            records={recentRecords}
            onSelect={handleRecentSelect}
            fallback={hint}
          />
        ) : isTooShort ? (
          hint
        ) : error ? (
          <div
            role="alert"
            className="px-4 py-6 text-center text-sm text-destructive"
          >
            {translate("crm.search.error")}
          </div>
        ) : isPending ? (
          <div className="px-4 py-6 text-center text-sm text-muted-foreground">
            {translate("crm.common.loading")}
          </div>
        ) : (
          <>
            <CommandEmpty className="px-4 py-6 text-center text-sm">
              {translate("crm.search.empty")}
            </CommandEmpty>
            {SEARCH_RESOURCES.map(({ name, icon: Icon, labelKey }) => {
              const groupResults = linkedResults.filter(
                ({ result }) => result.resource === name,
              );
              if (groupResults.length === 0) {
                return null;
              }
              const hiddenCount = expandedGroups.has(name)
                ? 0
                : Math.max(0, groupResults.length - GROUP_PREVIEW_SIZE);
              const shownResults = groupResults.slice(
                0,
                groupResults.length - hiddenCount,
              );
              return (
                <CommandGroup
                  key={name}
                  heading={translate(labelKey)}
                  className="[&_[cmdk-group-heading]]:text-sm"
                >
                  {shownResults.map(({ result, url }) => {
                    const title =
                      result.title || translate("crm.search.untitled_result");
                    // A note's or task's title is the start of its text: when
                    // the match is further in, show the text around it instead.
                    const isTitleFromContent =
                      !!result.content && result.content.startsWith(title);
                    const snippet = result.content
                      ? getSnippet(
                          title,
                          result.content,
                          terms,
                          isTitleFromContent ? TITLE_SNIPPET_RADIUS : undefined,
                        )
                      : null;
                    const displayedTitle =
                      isTitleFromContent && snippet ? snippet : title;
                    const secondLine = isTitleFromContent ? null : snippet;
                    return (
                      <CommandItem
                        key={`${result.resource}.${result.record_id}`}
                        value={`${result.resource}.${result.record_id}`}
                        onSelect={() => handleSelect(url, result)}
                        className="items-start text-base"
                      >
                        <Icon className="mt-0.5 shrink-0" />
                        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <div className="flex min-w-0 items-baseline gap-2">
                            <span
                              className={cn(
                                "min-w-0",
                                isTitleFromContent
                                  ? "line-clamp-2 break-words"
                                  : "truncate",
                              )}
                            >
                              <Highlighted
                                text={displayedTitle}
                                terms={terms}
                              />
                            </span>
                            {result.subtitle ? (
                              <span className="ml-auto shrink-0 text-sm text-muted-foreground">
                                {result.subtitle}
                              </span>
                            ) : null}
                          </div>
                          {secondLine ? (
                            <span className="line-clamp-2 text-sm text-muted-foreground">
                              <Highlighted text={secondLine} terms={terms} />
                            </span>
                          ) : null}
                        </div>
                      </CommandItem>
                    );
                  })}
                  {hiddenCount > 0 ? (
                    <CommandItem
                      value={`${name}.show_more`}
                      onSelect={() =>
                        setExpandedGroups(
                          (groups) => new Set([...groups, name]),
                        )
                      }
                      className="text-sm text-muted-foreground"
                    >
                      <ChevronDown className="shrink-0" />
                      {translate("crm.search.show_more")}
                    </CommandItem>
                  ) : null}
                </CommandGroup>
              );
            })}
          </>
        )}
      </CommandList>
    </Command>
  );

  // Mobile: the whole screen. A drawer rather than a dialog, as it keeps the
  // list above the keyboard and stops drags from scrolling the page behind it.
  if (isMobile) {
    return (
      <>
        <Drawer open={open} onOpenChange={handleOpenChange}>
          <DrawerVirtualKeyboardProvider>
            <DrawerContent
              // openDialog focuses the input, during the tap
              initialFocus={false}
              className="h-dvh max-h-none data-[swipe-direction=down]:rounded-t-none pb-[max(var(--drawer-keyboard-inset),env(safe-area-inset-bottom))]"
            >
              <DrawerTitle className="sr-only">
                {translate("crm.search.title")}
              </DrawerTitle>
              <DrawerDescription className="sr-only">
                {translate("crm.search.placeholder")}
              </DrawerDescription>
              {command}
            </DrawerContent>
          </DrawerVirtualKeyboardProvider>
        </Drawer>
        <TaskCreateSheet open={taskOpen} onOpenChange={setTaskOpen} />
      </>
    );
  }

  return (
    <>
      <Dialog open={open} onOpenChange={handleOpenChange}>
        {/* Pinned near the top so the box grows downwards as results arrive
            instead of re-centering on every keystroke. */}
        <DialogContent
          showCloseButton={false}
          className="overflow-hidden p-0 top-[12vh] translate-y-0 sm:max-w-xl"
        >
          {/* inside the content, so nothing renders while the dialog is closed */}
          <DialogHeader className="sr-only">
            <DialogTitle>{translate("crm.search.title")}</DialogTitle>
            <DialogDescription>
              {translate("crm.search.placeholder")}
            </DialogDescription>
          </DialogHeader>
          {command}
        </DialogContent>
      </Dialog>
      <TaskCreateSheet open={taskOpen} onOpenChange={setTaskOpen} />
    </>
  );
};
