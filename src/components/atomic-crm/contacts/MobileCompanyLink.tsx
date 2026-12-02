import { useGetOne } from "ra-core";
import { Link } from "react-router";

import { CompanyAvatar } from "../companies/CompanyAvatar";
import type { Company } from "../types";

/**
 * The company of a contact on a phone: the name as a text link, or only the
 * logo, both at least 44 px high so a thumb can hit them.
 */
export const MobileCompanyLink = ({
  companyId,
  avatarOnly = false,
}: {
  companyId: Company["id"];
  avatarOnly?: boolean;
}) => {
  const { data: company } = useGetOne<Company>("companies", { id: companyId });
  if (!company) return null;
  const to = `/companies/${company.id}/show`;
  if (avatarOnly) {
    return (
      <Link
        to={to}
        aria-hidden="true"
        tabIndex={-1}
        title={company.name}
        className="flex size-11 shrink-0 items-center justify-center rounded-full"
      >
        <CompanyAvatar record={company} />
      </Link>
    );
  }
  return (
    <Link to={to} className="inline-flex min-h-11 items-center underline">
      {company.name}
    </Link>
  );
};
