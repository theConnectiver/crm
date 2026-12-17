import { useId } from "react";
import { useGetMany, useTranslate } from "ra-core";
import { ErrorState } from "../misc/ErrorState";
import type { Company, Contact } from "../types";
import { AgendaItemRow } from "./AgendaItemRow";
import type { useTodayAgenda } from "./useTodayAgenda";

/**
 * Today's appointments and tasks as a list, with directions and call actions.
 * The agenda and the contacts it refers to are loaded by the cockpit (one call
 * for all contacts); the companies, needed for addresses, are loaded here.
 */
export const CockpitAgenda = ({
  agenda,
  contacts,
}: {
  agenda: ReturnType<typeof useTodayAgenda>;
  contacts: Contact[];
}) => {
  const headingId = useId();
  const translate = useTranslate();
  const { items, isPending, error, refetch } = agenda;

  const companyIds = [
    ...new Set(
      contacts
        .map((contact) => contact.company_id)
        .filter((id): id is number | string => id != null),
    ),
  ];

  const { data: companiesData } = useGetMany<Company>(
    "companies",
    { ids: companyIds },
    { enabled: companyIds.length > 0 },
  );
  const companies = companiesData ?? [];

  // The events failed to load but tasks are still listed: keep them visible
  // and report the failure for the events part only.
  const hasTasks = items.length > 0;
  if (error != null && !hasTasks) {
    return <ErrorState error={error} onRetry={refetch} />;
  }

  if (isPending || !hasTasks) {
    return null;
  }

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-1">
      <h3
        id={headingId}
        className="px-3 text-sm font-medium text-muted-foreground"
      >
        {translate("crm.home.agenda.title")} ({items.length})
      </h3>
      <ul className="flex flex-col">
        {items.map((item) => {
          const contact = contacts.find(
            (candidate) => String(candidate.id) === String(item.contactId),
          );
          const company =
            contact?.company_id == null
              ? undefined
              : companies.find(
                  (candidate) =>
                    String(candidate.id) === String(contact.company_id),
                );
          return (
            <AgendaItemRow
              key={item.key}
              item={item}
              contact={contact}
              company={company}
            />
          );
        })}
      </ul>
      {error != null ? (
        <ErrorState
          error={error}
          onRetry={refetch}
          title={translate("crm.home.agenda.events_error")}
        />
      ) : null}
    </section>
  );
};
