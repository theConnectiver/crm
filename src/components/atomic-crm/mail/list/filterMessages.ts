import type { MailMessage } from "../mailbox-switch/mailApi";

export type ListFilters = {
  unreadOnly: boolean;
  from: string;
  subject: string;
  withAttachment: boolean;
};

export const NO_FILTERS: ListFilters = {
  unreadOnly: false,
  from: "",
  subject: "",
  withAttachment: false,
};

export const hasAdvancedFilters = (f: ListFilters): boolean =>
  f.from.trim() !== "" || f.subject.trim() !== "" || f.withAttachment;

const has = (haystack: string, needle: string) =>
  haystack.toLowerCase().includes(needle.trim().toLowerCase());

/** The messages of the page that pass every active filter (an empty filter keeps all). */
export function filterMessages(
  messages: readonly MailMessage[],
  filters: ListFilters,
): MailMessage[] {
  return messages.filter((m) => {
    if (filters.unreadOnly && m.keywords.$seen === true) return false;
    if (filters.withAttachment && !m.hasAttachment) return false;
    if (
      filters.from.trim() &&
      !m.from.some((a) => has(`${a.name ?? ""} ${a.email}`, filters.from))
    )
      return false;
    if (filters.subject.trim() && !has(m.subject, filters.subject))
      return false;
    return true;
  });
}
