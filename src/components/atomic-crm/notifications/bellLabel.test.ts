import { describe, expect, it } from "vitest";

import { i18nProvider } from "../providers/commons/i18nProvider";

describe("notification bell label", () => {
  it.each([
    [0, "Notifications (0 non lue)"],
    [1, "Notifications (1 non lue)"],
    [10, "Notifications (10 non lues)"],
  ])("reads in full for %i unread", (count, label) => {
    expect(
      i18nProvider.translate("crm.notifications.bell", { smart_count: count }),
    ).toBe(label);
  });
});
