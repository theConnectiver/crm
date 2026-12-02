import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// The phone layout stops at 768 px (Tailwind `md`), as everywhere else.
const files = [
  "src/components/atomic-crm/mail/MailModulePage.tsx",
  "src/components/atomic-crm/tasks/TaskFormContent.tsx",
  "src/components/admin/clear-input-button.tsx",
];

describe("phone breakpoint", () => {
  it.each(files)("%s switches at 768 px, never at 760 px", (file) => {
    const source = readFileSync(file, "utf8");

    expect(source).not.toMatch(/759px|\b760 ?px/);
    expect(source).toMatch(/max-md/);
  });
});

describe("no leftover 760 px width", () => {
  it.each([
    "src/components/atomic-crm/settings/SessionsPanel.tsx",
    "src/components/atomic-crm/contacts/ContactList.tsx",
  ])("%s has no 760 value", (file) => {
    expect(readFileSync(file, "utf8")).not.toMatch(/\b760\b/);
  });
});
