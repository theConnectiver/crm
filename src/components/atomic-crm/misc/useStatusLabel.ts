import { useTranslate } from "ra-core";

/**
 * Label of a note/contact status: the catalogue entry
 * `crm.contact_records.statuses.<value>` when there is one, else the label of
 * the configuration (so a custom status still shows).
 */
export const useStatusLabel = () => {
  const translate = useTranslate();
  return (status: { value: string; label: string }): string =>
    translate(`crm.contact_records.statuses.${status.value}`, {
      _: status.label,
    });
};
