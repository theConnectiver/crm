import { useRecordContext, useTranslate } from "ra-core";

import { ContactBackgroundInfo } from "../contacts/ContactBackgroundInfo";
import { ContactStatusSelector } from "../contacts/ContactInputs";
import { ContactPersonalInfo } from "../contacts/ContactPersonalInfo";
import { TagsListEdit } from "../contacts/TagsListEdit";
import { AsideSection } from "../misc/AsideSection";
import type { Contact } from "../types";

/**
 * Interim content of the side zone (320 px) and of the phone "Infos" tab: the
 * details the contact page used to show beside the notes. A later parcel swaps
 * it through `hubSlots.ts`.
 */
export const HubAside = () => {
  const record = useRecordContext<Contact>();
  const translate = useTranslate();
  if (!record) return null;
  return (
    <div className="text-sm">
      <AsideSection title={translate("resources.notes.fields.status")}>
        <ContactStatusSelector />
      </AsideSection>
      <AsideSection
        title={translate("resources.contacts.field_categories.personal_info")}
      >
        <ContactPersonalInfo />
      </AsideSection>
      <AsideSection
        title={translate("resources.contacts.field_categories.background_info")}
      >
        <ContactBackgroundInfo />
      </AsideSection>
      <AsideSection
        title={translate("resources.tags.name", { smart_count: 2 })}
      >
        <TagsListEdit />
      </AsideSection>
    </div>
  );
};
