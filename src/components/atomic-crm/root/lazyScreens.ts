import { lazyScreen } from "./lazyPreload";

// Every top-level screen is its own chunk, fetched when its route opens. The
// shell (Layout) and the login page stay eager. The Suspense boundary is the
// one in Layout, which shows the French page skeleton while a chunk loads.
export const AdministrationPage = lazyScreen(() =>
  import("../admin/AdministrationPage").then((m) => ({
    default: m.AdministrationPage,
  })),
);
export const SystemPage = lazyScreen(() =>
  import("../system/SystemPage").then((m) => ({ default: m.SystemPage })),
);
export const ApprovalsPage = lazyScreen(() =>
  import("../approvals/ApprovalsPage").then((m) => ({
    default: m.ApprovalsPage,
  })),
);
export const SequencesPage = lazyScreen(() =>
  import("../sequences/SequencesPage").then((m) => ({
    default: m.SequencesPage,
  })),
);
export const SequenceEnrollments = lazyScreen(() =>
  import("../sequences/SequenceEnrollments").then((m) => ({
    default: m.SequenceEnrollments,
  })),
);
export const AssistantPage = lazyScreen(() =>
  import("../assistant/AssistantPage").then((m) => ({
    default: m.AssistantPage,
  })),
);
export const ActivityPage = lazyScreen(() =>
  import("../activity/ActivityPage").then((m) => ({
    default: m.ActivityPage,
  })),
);
export const AiAccessPage = lazyScreen(() =>
  import("../ai-access/AiAccessPage").then((m) => ({
    default: m.AiAccessPage,
  })),
);
export const Dashboard = lazyScreen(() =>
  import("../dashboard/Dashboard").then((m) => ({ default: m.Dashboard })),
);
export const MobileDashboard = lazyScreen(() =>
  import("../dashboard/MobileDashboard").then((m) => ({
    default: m.MobileDashboard,
  })),
);
export const ObjectsPage = lazyScreen(() =>
  import("../objects/ObjectsPage").then((m) => ({ default: m.ObjectsPage })),
);
export const ReportsPage = lazyScreen(() =>
  import("../reports/ReportsPage").then((m) => ({ default: m.ReportsPage })),
);
export const TagsPage = lazyScreen(() =>
  import("../tags/TagsPage").then((m) => ({ default: m.TagsPage })),
);
export const TasksPage = lazyScreen(() =>
  import("../tasks/TasksPage").then((m) => ({ default: m.TasksPage })),
);
export const CalendarPage = lazyScreen(() =>
  import("../calendar/views/CalendarPage").then((m) => ({
    default: m.CalendarPage,
  })),
);
export const ContactsModulePage = lazyScreen(() =>
  import("../contactsModule/ContactsModulePage").then((m) => ({
    default: m.ContactsModulePage,
  })),
);
export const MailModulePage = lazyScreen(() =>
  import("../mail/MailModulePage").then((m) => ({
    default: m.MailModulePage,
  })),
);
export const ImportPage = lazyScreen(() =>
  import("../misc/ImportPage").then((m) => ({ default: m.ImportPage })),
);
export const BookingPage = lazyScreen(() =>
  import("../calendar/booking/BookingPage").then((m) => ({
    default: m.BookingPage,
  })),
);
export const IcsFeedPage = lazyScreen(() =>
  import("../calendar/ics/IcsFeedPage").then((m) => ({
    default: m.IcsFeedPage,
  })),
);
export const DevicesPage = lazyScreen(() =>
  import("../phones/DevicesPage").then((m) => ({ default: m.DevicesPage })),
);
export const ProfilePage = lazyScreen(() =>
  import("../settings/ProfilePage").then((m) => ({ default: m.ProfilePage })),
);
export const NoteShowPage = lazyScreen(() =>
  import("../notes/NoteShowPage").then((m) => ({ default: m.NoteShowPage })),
);
export const ReglagesPage = lazyScreen(() =>
  import("../settings/ReglagesPage").then((m) => ({
    default: m.ReglagesPage,
  })),
);
export const ContactList = lazyScreen(() =>
  import("../contacts/ContactList").then((m) => ({ default: m.ContactList })),
);
export const ContactListMobile = lazyScreen(() =>
  import("../contacts/ContactList").then((m) => ({
    default: m.ContactListMobile,
  })),
);
export const NotificationsPage = lazyScreen(() =>
  import("../notifications/NotificationsPage").then((m) => ({
    default: m.NotificationsPage,
  })),
);
export const DealQuotes = lazyScreen(() =>
  import("../quotes/DealQuotes").then((m) => ({ default: m.DealQuotes })),
);
