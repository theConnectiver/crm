import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useMemo } from "react";

import { CARD_RENDERERS } from "../cards/cardRegistry";
import { hubTimelineKey } from "../hubKeys";
import {
  timelineApi,
  type TimelineApi,
  type TimelineKind,
} from "./timelineApi";
import { chronological } from "./timelineRows";

/** Only the kinds that have a card are requested, so none uses up a page unseen. */
const timelineKinds = (): TimelineKind[] =>
  (Object.keys(CARD_RENDERERS) as TimelineKind[]).sort();

/** Pages of the timeline, newest page first; `items` is flat and oldest first. */
export const useTimeline = (
  contactId: number | string,
  api: TimelineApi = timelineApi,
) => {
  const kinds = timelineKinds();
  const query = useInfiniteQuery({
    queryKey: [...hubTimelineKey(contactId), kinds.join(",")],
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) =>
      api.getPage(contactId, { kinds, cursor: pageParam }),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
  const items = useMemo(
    () => chronological(query.data?.pages ?? []),
    [query.data],
  );
  return { ...query, items };
};

/** Timestamp (ms) of the newest mail with this contact, or null. */
export const useLastExchange = (
  contactId: number | string | undefined,
  api: TimelineApi = timelineApi,
) =>
  useQuery({
    queryKey: [...hubTimelineKey(contactId ?? ""), "last"],
    enabled: contactId !== undefined,
    queryFn: async (): Promise<number | null> => {
      const page = await api.getPage(contactId as number | string, {
        kinds: ["mail"],
        cursor: null,
        limit: 1,
      });
      return page.items[0]?.ts ?? null;
    },
  });
