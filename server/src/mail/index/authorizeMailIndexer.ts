import { authorizeMailIndexer } from "../../auth/guard.ts";

// Only files under mail/ may import this (test/mail-index.test.ts), like
// the Web Push scheduler guard for push/. The feed worker (HUB-3) gets its Actor here.
export const mailIndexerActor = authorizeMailIndexer;
