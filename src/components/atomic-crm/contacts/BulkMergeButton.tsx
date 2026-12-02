import {
  RecordContextProvider,
  useGetMany,
  useListContext,
  useTranslate,
} from "ra-core";
import { useEffect, useState } from "react";
import { IconAction } from "../misc/IconAction";

import type { Contact } from "../types";
import { ContactMergeDialog } from "./ContactMergeButton";

/**
 * Merge the selection: one contact opens the usual dialog (the other contact is
 * picked there); two contacts open it with the second one already kept.
 */
export const BulkMergeButton = () => {
  const translate = useTranslate();
  const { selectedIds = [], onUnselectItems } = useListContext<Contact>();
  const [open, setOpen] = useState(false);
  const canMerge = selectedIds.length === 1 || selectedIds.length === 2;
  const { data: selected } = useGetMany<Contact>(
    "contacts",
    { ids: selectedIds },
    { enabled: open && canMerge },
  );

  useEffect(() => {
    if (!canMerge) setOpen(false);
  }, [canMerge]);

  if (!canMerge) return null;
  const loser = selected?.find((contact) => contact.id === selectedIds[0]);

  return (
    <>
      <IconAction
        action="merge"
        variant="outline"
        label={translate("crm.contact_records.bulk_merge")}
        onClick={() => setOpen(true)}
      />
      {open && loser ? (
        <RecordContextProvider value={loser}>
          <ContactMergeDialog
            open
            initialWinnerId={selectedIds[1]}
            onClose={() => {
              setOpen(false);
              onUnselectItems();
            }}
          />
        </RecordContextProvider>
      ) : null}
    </>
  );
};
