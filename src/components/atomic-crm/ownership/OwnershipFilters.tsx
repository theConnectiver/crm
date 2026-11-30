import { Building2, UserRound } from "lucide-react";
import { useGetList, useTranslate } from "ra-core";
import { ToggleFilterButton } from "@/components/admin/toggle-filter-button";
import { useIsMobile } from "@/hooks/use-mobile";

import { FilterCategory } from "../filters/FilterCategory";
import { useCurrentUser, useUsers, type Organization } from "./useOwnership";

// The API's maximum page size: every organization is listed, no cap of our own.
const ALL_ORGANIZATIONS = 1000;
const buttonClass = "w-auto md:w-full max-w-full justify-between h-10 md:h-8";

/** Owner filter: "Me" first, then the other users. Narrows the list; hides nothing by default. */
export const OwnerFilter = ({
  label = "crm.ownership.owner",
}: {
  label?: string;
}) => {
  const isMobile = useIsMobile();
  const me = useCurrentUser();
  const { users } = useUsers();
  if (users.length === 0) return null;
  return (
    <FilterCategory icon={<UserRound className="h-4 w-4" />} label={label}>
      {me && (
        <ToggleFilterButton
          className={buttonClass}
          label="crm.common.me"
          value={{ owner_id: me.id }}
          size={isMobile ? "lg" : undefined}
        />
      )}
      {users
        .filter((user) => user.id !== me?.id)
        .map((user) => (
          <ToggleFilterButton
            key={user.id}
            className={buttonClass}
            label={<span className="min-w-0 truncate">{user.email}</span>}
            value={{ owner_id: user.id }}
            size={isMobile ? "lg" : undefined}
          />
        ))}
    </FilterCategory>
  );
};

/** Organization filter; contacts also get the "draft" toggle (no organization). */
export const OrganizationFilter = ({
  drafts = false,
}: {
  drafts?: boolean;
}) => {
  const isMobile = useIsMobile();
  const { data } = useGetList<Organization>("organizations", {
    pagination: { page: 1, perPage: ALL_ORGANIZATIONS },
    sort: { field: "name", order: "ASC" },
  });
  if (!drafts && !data?.length) return null;
  return (
    <FilterCategory
      icon={<Building2 className="h-4 w-4" />}
      label="crm.ownership.organization"
    >
      {drafts && (
        <ToggleFilterButton
          className={buttonClass}
          label="crm.ownership.drafts"
          value={{ is_draft: 1 }}
          size={isMobile ? "lg" : undefined}
        />
      )}
      {data?.map((organization) => (
        <ToggleFilterButton
          key={organization.id}
          className={buttonClass}
          label={<span className="min-w-0 truncate">{organization.name}</span>}
          value={{ organization_id: organization.id }}
          size={isMobile ? "lg" : undefined}
        />
      ))}
    </FilterCategory>
  );
};

/** Owner and organization of a record, as one muted line for a list row. */
export const OwnershipLine = ({
  ownerEmail,
  organizationName,
  isDraft = false,
  className = "text-sm text-muted-foreground",
  ownedByKey = "crm.ownership.owned_by",
}: {
  ownerEmail?: string | null;
  organizationName?: string | null;
  isDraft?: boolean;
  className?: string;
  ownedByKey?: string;
}) => {
  const translate = useTranslate();
  const parts = [
    organizationName ??
      (isDraft ? translate("crm.ownership.draft") : undefined),
    ownerEmail ? translate(ownedByKey, { owner: ownerEmail }) : undefined,
  ].filter(Boolean);
  if (parts.length === 0) return null;
  return <div className={className}>{parts.join(" · ")}</div>;
};
