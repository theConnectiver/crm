import { Handshake } from "lucide-react";
import { useGetList, useRecordContext, useTranslate } from "ra-core";
import { Link } from "react-router";

import { CLOSED_STAGES } from "../../dashboard/useHomeCounts";
import { findDealLabel } from "../../deals/dealUtils";
import { useDealStages } from "../../deals/useDealPipeline";
import { IconActionLink } from "../../misc/IconAction";
import type { Contact, Deal } from "../../types";
import { PanelEmpty, PanelSection, PanelSkeleton } from "./PanelSection";

/**
 * The open deals of the contact, each with its stage. The "+" icon opens the
 * deal form with this contact already chosen.
 */
export const DealsSection = () => {
  const record = useRecordContext<Contact>();
  const translate = useTranslate();
  const { stages } = useDealStages();
  const { data: deals, isPending } = useGetList<Deal>(
    "deals",
    {
      pagination: { page: 1, perPage: 100 },
      sort: { field: "updated_at", order: "DESC" },
      filter: { "contact_ids@cs": `{${record?.id}}` },
    },
    { enabled: !!record },
  );
  if (!record) return null;
  if (isPending) return <PanelSkeleton />;
  const open = (deals ?? []).filter(
    (deal) => !deal.archived_at && !CLOSED_STAGES.includes(deal.stage),
  );
  return (
    <PanelSection
      title={translate("crm.hub.tabs.deals")}
      action={
        <IconActionLink
          action="add"
          label={translate("crm.hub.panel.add_deal")}
          to="/deals/create"
          state={{ contact_id: record.id }}
        />
      }
    >
      {open.length === 0 ? (
        <PanelEmpty icon={Handshake} text={translate("crm.hub.deals_empty")} />
      ) : (
        <ul className="flex flex-col">
          {open.map((deal) => (
            <li key={deal.id}>
              <Link
                to={`/deals/${deal.id}/show`}
                className="flex min-h-11 flex-col justify-center gap-0.5 rounded-md px-2 py-1 text-sm hover:bg-muted md:min-h-8"
              >
                <span className="truncate font-medium">{deal.name}</span>
                <span className="truncate text-muted-foreground">
                  {findDealLabel(stages, deal.stage)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </PanelSection>
  );
};
