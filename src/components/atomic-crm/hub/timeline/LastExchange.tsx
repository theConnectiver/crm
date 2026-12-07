import { useLocaleState, useRecordContext, useTranslate } from "ra-core";

import type { Contact } from "../../types";
import { lastExchangeLabel } from "./timelineFormat";
import { timelineApi, type TimelineApi } from "./timelineApi";
import { useLastExchange } from "./useTimeline";

/**
 * The presence line of the hub header: "Dernier échange il y a 2 h". Nothing
 * while loading, on failure, or when the contact has no mail.
 */
export const LastExchange = ({ api = timelineApi }: { api?: TimelineApi }) => {
  const record = useRecordContext<Contact>();
  const translate = useTranslate();
  const [locale = "fr"] = useLocaleState();
  const { data } = useLastExchange(record?.id, api);
  if (data === null || data === undefined) return null;
  return (
    <p
      data-slot="hub-presence"
      className="truncate text-xs leading-4 text-muted-foreground"
    >
      {lastExchangeLabel(data, new Date(), locale, translate)}
    </p>
  );
};
