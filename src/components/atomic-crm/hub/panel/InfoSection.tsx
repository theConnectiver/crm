import { Suspense, useState } from "react";
import { useRecordContext, useTranslate } from "ra-core";

import { ContactBackgroundInfo } from "../../contacts/ContactBackgroundInfo";
import { ContactStatusSelector } from "../../contacts/ContactInputs";
import { ContactPersonalInfo } from "../../contacts/ContactPersonalInfo";
import {
  AddContactValue,
  EditableContactValues,
} from "../../contacts/EditableContactValues";
import { TagsListEdit } from "../../contacts/TagsListEdit";
import { IconAction } from "../../misc/IconAction";
import { SequenceEnrollments } from "../../root/lazyScreens";
import type { Contact } from "../../types";
import { PanelSection } from "./PanelSection";

/**
 * The details of the contact: status, phone numbers, addresses, tags and the
 * background lines. Each value edits in place; the "+" icon opens one input
 * that adds a phone number or an address.
 */
export const InfoSection = () => {
  const record = useRecordContext<Contact>();
  const translate = useTranslate();
  const [adding, setAdding] = useState(false);
  if (!record) return null;
  return (
    <PanelSection
      title={translate("crm.hub.tabs.infos")}
      action={
        <IconAction
          action="add"
          label={translate("crm.hub.panel.add_info")}
          onClick={() => setAdding(true)}
        />
      }
    >
      <div className="flex flex-col gap-4 text-sm">
        <div className="max-md:[&_button]:min-h-11 max-md:[&_select]:min-h-11">
          <ContactStatusSelector />
        </div>
        <div>
          <ContactPersonalInfo
            valueLists={{
              email: <EditableContactValues field="email_jsonb" />,
              phone: <EditableContactValues field="phone_jsonb" />,
            }}
          />
          {adding ? <AddContactValue onClose={() => setAdding(false)} /> : null}
        </div>
        <ContactBackgroundInfo />
        <TagsListEdit />
        <Suspense fallback={null}>
          <SequenceEnrollments target={{ contactId: Number(record.id) }} />
        </Suspense>
      </div>
    </PanelSection>
  );
};
