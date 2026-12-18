import type { ConversationItem } from "./readerApi";

export type DayGroup = {
  key: string;
  label: string;
  items: ConversationItem[];
};

const dayKey = (date: Date): string =>
  `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;

/** Groups messages (already oldest first) by local calendar day; undated ones join the previous day. */
export const groupByDay = (
  items: readonly ConversationItem[],
  locale: string,
): DayGroup[] => {
  const format = new Intl.DateTimeFormat(locale, { dateStyle: "full" });
  const groups: DayGroup[] = [];
  for (const item of items) {
    const date = item.receivedAt ? new Date(item.receivedAt) : null;
    const key = date ? dayKey(date) : (groups[groups.length - 1]?.key ?? "");
    const last = groups[groups.length - 1];
    if (last && last.key === key) {
      last.items.push(item);
    } else {
      groups.push({
        key,
        label: date ? format.format(date) : "",
        items: [item],
      });
    }
  }
  return groups;
};
