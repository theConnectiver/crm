import type { TimelineItem, TimelinePage } from "./timelineApi";

export type TimelineRow = {
  item: TimelineItem;
  /** First item of its calendar day: a day separator goes above it. */
  showDay: boolean;
  /** Mail whose subject differs from the previous mail: a heading goes above it. */
  showSubject: boolean;
};

const REPLY_PREFIX = /^(?:re|fw|fwd|tr)\s*:\s*/i;

/** `Re: Devis` and `TR : devis` are the same subject as `Devis`. */
export const normalizeSubject = (subject: string): string => {
  let text = subject.trim();
  while (REPLY_PREFIX.test(text)) text = text.replace(REPLY_PREFIX, "");
  return text.trim().toLowerCase();
};

const dayKey = (ts: number): string => {
  const date = new Date(ts);
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
};

/**
 * Pages arrive newest first, items inside a page newest first. The screen reads
 * oldest first (a chat), so the flat list is reversed. A repeated `kind:id`
 * (the same item on two pages after a refetch) is kept once.
 */
export const chronological = (
  pages: readonly TimelinePage[],
): TimelineItem[] => {
  const seen = new Set<string>();
  const newestFirst: TimelineItem[] = [];
  for (const page of pages) {
    for (const item of page.items) {
      const key = `${item.kind}:${item.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      newestFirst.push(item);
    }
  }
  return newestFirst.reverse();
};

/** Decorates an oldest-first list with where the separators and headings go. */
export const buildRows = (items: readonly TimelineItem[]): TimelineRow[] => {
  let previousDay = "";
  let previousSubject: string | null = null;
  return items.map((item) => {
    const day = dayKey(item.ts);
    const showDay = day !== previousDay;
    previousDay = day;
    let showSubject = false;
    if (item.kind === "mail") {
      const subject = normalizeSubject(item.subject);
      // A mail without subject neither shows nor resets the heading.
      if (subject !== "") {
        showSubject = subject !== previousSubject;
        previousSubject = subject;
      }
    }
    return { item, showDay, showSubject };
  });
};
