import {
  createHttpClient,
  type HttpClient,
} from "../providers/http/httpClient";
import type { TimelineItem } from "../hub/timeline/timelineApi";

export type CompanyHub = {
  contacts: {
    id: number;
    firstName: string | null;
    lastName: string | null;
    title: string | null;
    mailCount: number;
  }[];
  deals: { id: number; name: string; stage: string; archived: boolean }[];
  /** Mails of the caller's own mailbox only (D-H3). */
  mailCount: number;
  items: TimelineItem[];
};

/** Client of `GET /api/companies/:id/hub` (CRM-3). */
export const getCompanyHub = async (
  companyId: number | string,
  client: HttpClient = createHttpClient(),
): Promise<CompanyHub | null> => {
  const { data } = await client.request<CompanyHub>(
    `/api/companies/${encodeURIComponent(String(companyId))}/hub`,
  );
  return Array.isArray(data?.items) ? data : null;
};
