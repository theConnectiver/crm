import { authorizeCalendarIndexer } from "../auth/guard.ts";

// Only files under calendar/ may import this (test/event-index.test.ts), like
// the mail indexer guard for mail/. The feed worker gets its Actor here.
export const calendarIndexerActor = authorizeCalendarIndexer;
