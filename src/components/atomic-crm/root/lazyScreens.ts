import { lazy } from "react";

// Every top-level screen is its own chunk, fetched when its route opens. The
// shell (Layout) and the login page stay eager. The Suspense boundary is the
// one in Layout, which shows the French page skeleton while a chunk loads.
export const AdministrationPage = lazy(() =>
  import("../admin/AdministrationPage").then((m) => ({
    default: m.AdministrationPage,
  })),
);
export const SystemPage = lazy(() =>
  import("../system/SystemPage").then((m) => ({ default: m.SystemPage })),
);
export const ApprovalsPage = lazy(() =>
  import("../approvals/ApprovalsPage").then((m) => ({
    default: m.ApprovalsPage,
  })),
);
export const AiAccessPage = lazy(() =>
  import("../ai-access/AiAccessPage").then((m) => ({
    default: m.AiAccessPage,
  })),
);
export const Dashboard = lazy(() =>
  import("../dashboard/Dashboard").then((m) => ({ default: m.Dashboard })),
);
export const MobileDashboard = lazy(() =>
  import("../dashboard/MobileDashboard").then((m) => ({
    default: m.MobileDashboard,
  })),
);
export const TagsPage = lazy(() =>
  import("../tags/TagsPage").then((m) => ({ default: m.TagsPage })),
);
export const TasksPage = lazy(() =>
  import("../tasks/TasksPage").then((m) => ({ default: m.TasksPage })),
);
export const CalendarPage = lazy(() =>
  import("../calendar/views/CalendarPage").then((m) => ({
    default: m.CalendarPage,
  })),
);
export const ContactsModulePage = lazy(() =>
  import("../contactsModule/ContactsModulePage").then((m) => ({
    default: m.ContactsModulePage,
  })),
);
export const MailModulePage = lazy(() =>
  import("../mail/MailModulePage").then((m) => ({
    default: m.MailModulePage,
  })),
);
export const ImportPage = lazy(() =>
  import("../misc/ImportPage").then((m) => ({ default: m.ImportPage })),
);
export const IcsFeedPage = lazy(() =>
  import("../calendar/ics/IcsFeedPage").then((m) => ({
    default: m.IcsFeedPage,
  })),
);
export const DevicesPage = lazy(() =>
  import("../phones/DevicesPage").then((m) => ({ default: m.DevicesPage })),
);
export const ProfilePage = lazy(() =>
  import("../settings/ProfilePage").then((m) => ({ default: m.ProfilePage })),
);
export const NoteShowPage = lazy(() =>
  import("../notes/NoteShowPage").then((m) => ({ default: m.NoteShowPage })),
);
export const ReglagesPage = lazy(() =>
  import("../settings/ReglagesPage").then((m) => ({
    default: m.ReglagesPage,
  })),
);
export const ContactList = lazy(() =>
  import("../contacts/ContactList").then((m) => ({ default: m.ContactList })),
);
export const ContactListMobile = lazy(() =>
  import("../contacts/ContactList").then((m) => ({
    default: m.ContactListMobile,
  })),
);
