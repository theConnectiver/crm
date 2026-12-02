import {
  Archive,
  ArrowLeft,
  Bold,
  BookmarkPlus,
  BookUser,
  CalendarCheck,
  CalendarClock,
  CalendarPlus2,
  CalendarPlus,
  CalendarX2,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  CircleDot,
  CircleX,
  Copy,
  Check,
  Download,
  EllipsisVertical,
  Eraser,
  EyeOff,
  FilterX,
  FolderInput,
  FolderPlus,
  Forward,
  HandCoins,
  ImageDown,
  Italic,
  Link2,
  List,
  ListOrdered,
  ListPlus,
  LocateFixed,
  Mail,
  MailPlus,
  MailOpen,
  Maximize2,
  PenLine,
  Paperclip,
  Quote,
  RefreshCw,
  Reply,
  ReplyAll,
  Save,
  Send,
  ShieldAlert,
  SlidersHorizontal,
  Star,
  StarOff,
  Trash2,
  Underline,
  Unlink,
  UserMinus,
  UserPlus,
  FileMinus,
  X,
  createLucideIcon,
  type LucideIcon,
} from "lucide-react";

/**
 * lucide has no "building with a plus" yet. Drawn here from the `Building`
 * outline (narrower, so the plus fits) so it cannot be taken for the sidebar's
 * `Building2`. Listed in `COMPOSED_ICONS` for the registry test.
 */
const BuildingPlus = createLucideIcon("building-plus", [
  ["path", { d: "M4 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v6", key: "body" }],
  ["path", { d: "M8 6h.01", key: "w1" }],
  ["path", { d: "M12 6h.01", key: "w2" }],
  ["path", { d: "M8 10h.01", key: "w3" }],
  ["path", { d: "M12 10h.01", key: "w4" }],
  ["path", { d: "M8 14h.01", key: "w5" }],
  ["path", { d: "M4 22h6", key: "base" }],
  ["path", { d: "M18 14v8", key: "plusv" }],
  ["path", { d: "M14 18h8", key: "plush" }],
]);
export const COMPOSED_ICONS: readonly LucideIcon[] = [BuildingPlus];

/**
 * The one registry of action icons: a stable action key, one icon. The same
 * action keeps the same icon on every screen, and two actions never share one
 * (a test fails on a duplicate, and on an icon that is also a navigation icon).
 * Screens draw an action with `IconAction` and never import an action icon
 * from `lucide-react` themselves.
 *
 * Keep icons away from `layout/navModel.ts` (Inbox, CalendarDays, Contact,
 * Building2, DollarSign, ListTodo, Tag...): a sidebar entry is not an action.
 */
export const ACTION_ICONS = {
  // Mail: actions on messages
  archive: Archive,
  markRead: MailOpen,
  markUnread: Mail,
  flag: Star,
  unflag: StarOff,
  junk: ShieldAlert,
  move: FolderInput,
  trash: Trash2,
  destroy: Eraser,
  reply: Reply,
  replyAll: ReplyAll,
  forward: Forward,
  back: ArrowLeft,
  addSenderToContacts: BookUser,
  download: Download,
  showImages: ImageDown,
  // Mail: list
  compose: PenLine,
  unreadOnly: CircleDot,
  advancedSearch: SlidersHorizontal,
  resetFilters: FilterX,
  previousPage: ChevronsLeft,
  nextPage: ChevronsRight,
  // Mail: folders
  newFolder: FolderPlus,
  folderMenu: EllipsisVertical,
  // Mail: composer
  send: Send,
  attach: Paperclip,
  composerClose: X,
  composerFull: Maximize2,
  showCc: MailPlus,
  showBcc: EyeOff,
  removeRecipient: UserMinus,
  removeAttachment: FileMinus,
  formatBold: Bold,
  formatItalic: Italic,
  formatUnderline: Underline,
  formatBullets: List,
  formatNumbered: ListOrdered,
  formatQuote: Quote,
  // Agenda
  newEvent: CalendarPlus2,
  today: LocateFixed,
  previousPeriod: ChevronLeft,
  nextPeriod: ChevronRight,
  saveAppointment: Save,
  createAppointment: CalendarPlus,
  cancelAppointment: CalendarX2,
  acceptInvitation: CalendarCheck,
  maybeInvitation: CalendarClock,
  declineInvitation: CircleX,
  createFeedLink: Link2,
  replaceFeedLink: RefreshCw,
  revokeFeedLink: Unlink,
  copy: Copy,
  copied: Check,
  // Top bar: the primary button of each list screen
  newContact: UserPlus,
  newCompany: BuildingPlus,
  newDeal: HandCoins,
  newTask: ListPlus,
  newTag: BookmarkPlus,
} as const satisfies Record<string, LucideIcon>;

export type ActionKey = keyof typeof ACTION_ICONS;
