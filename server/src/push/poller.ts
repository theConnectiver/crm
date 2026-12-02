import { authorizePushPoller } from "../auth/guard.ts";
import {
  stalwartAs,
  type StalwartAdminClient,
} from "../stalwart/admin/index.ts";

/**
 * The administration client of the push scheduler. Lives in push/ because
 * only server/src/push/ may import `authorizePushPoller`.
 */
export const pushPollerAdmin = (): StalwartAdminClient =>
  stalwartAs(authorizePushPoller());
