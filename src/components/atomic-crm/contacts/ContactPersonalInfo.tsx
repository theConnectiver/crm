import { useState } from "react";
import {
  useRecordContext,
  useTranslate,
  WithRecord,
  type Identifier,
} from "ra-core";
import { ArrayField } from "@/components/admin/array-field";
import { SingleFieldList } from "@/components/admin/single-field-list";
import { EmailField } from "@/components/admin/email-field";
import { Phone, Linkedin } from "lucide-react";
import type { ReactNode } from "react";
import {
  contactGender,
  translateContactGenderLabel,
  translatePersonalInfoTypeLabel,
} from "./contactModel";
import type { Contact } from "../types";
import { ActionGlyph } from "../misc/IconAction";

const isHttpsUrl = (value: unknown): value is string => {
  try {
    return typeof value === "string" && new URL(value).protocol === "https:";
  } catch {
    return false;
  }
};

/**
 * `valueLists` replaces the read-only e-mail and phone lists (the hub passes
 * lists that edit in place); the other rows are unchanged.
 */
export const ContactPersonalInfo = ({
  valueLists,
}: {
  valueLists?: { email: ReactNode; phone: ReactNode };
}) => {
  const record = useRecordContext<Contact>();
  const translate = useTranslate();

  if (!record) return null;

  return (
    <div>
      {valueLists ? (
        valueLists.email
      ) : (
        <ArrayField source="email_jsonb">
          <SingleFieldList className="flex-col gap-y-0">
            <EmailRow />
          </SingleFieldList>
        </ArrayField>
      )}

      {!!record.has_newsletter && (
        <p className="pl-6 py-1 text-sm text-muted-foreground">
          {translate("resources.contacts.fields.has_newsletter")}
        </p>
      )}

      {isHttpsUrl(record.linkedin_url) && (
        <PersonalInfoRow
          icon={<Linkedin className="w-4 h-4 text-muted-foreground" />}
          primary={
            <a
              className="underline hover:no-underline text-sm text-muted-foreground"
              href={record.linkedin_url}
              target="_blank"
              rel="noopener noreferrer"
              title={record.linkedin_url}
            >
              LinkedIn
            </a>
          }
        />
      )}
      {valueLists ? (
        valueLists.phone
      ) : (
        <ArrayField source="phone_jsonb">
          <SingleFieldList className="flex-col gap-y-0">
            <PhoneRow contactId={record.id} />
          </SingleFieldList>
        </ArrayField>
      )}
      {contactGender
        .map((genderOption) => {
          if (record.gender === genderOption.value) {
            return (
              <PersonalInfoRow
                key={genderOption.value}
                icon={
                  <genderOption.icon className="w-4 h-4 text-muted-foreground" />
                }
                primary={
                  <div>
                    {translateContactGenderLabel(genderOption, translate)}
                  </div>
                }
              />
            );
          }
          return null;
        })
        .filter(Boolean)}
    </div>
  );
};

const EmailRow = () => {
  const record = useRecordContext<{ email: string }>();
  const translate = useTranslate();
  const [copied, setCopied] = useState(false);

  if (!record) return null;

  const handleCopy = () => {
    navigator.clipboard.writeText(record.email).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  return (
    <PersonalInfoRow
      icon={
        <button
          type="button"
          onClick={handleCopy}
          title={translate("crm.common.copy")}
          className="text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
        >
          {copied ? (
            <ActionGlyph action="copied" className="w-4 h-4 text-green-500" />
          ) : (
            <ActionGlyph action="markUnread" className="w-4 h-4" />
          )}
        </button>
      }
      primary={<EmailField source="email" />}
    />
  );
};

// tel: lets a phone offer to call or text the number. An extension
// ("x123", "ext. 123") becomes a pause, which dialers send once connected.
// eslint-disable-next-line react-refresh/only-export-components
export const toTelHref = (number: string) =>
  `tel:${number
    .replace(/\s*(?:x|ext\.?)\s*(\d+)\s*$/i, ",$1")
    .replace(/[^\d+,]/g, "")}`;

const PhoneRow = ({ contactId }: { contactId: Identifier }) => {
  const record = useRecordContext<{ number: string }>();

  if (!record) return null;

  return (
    <PersonalInfoRow
      icon={<Phone className="w-4 h-4 text-muted-foreground" />}
      primary={
        <a
          className="underline hover:no-underline"
          href={toTelHref(record.number)}
          data-call={contactId}
        >
          {record.number}
        </a>
      }
      showType
    />
  );
};

const PersonalInfoRow = ({
  icon,
  primary,
  showType,
}: {
  icon: ReactNode;
  primary: ReactNode;
  showType?: boolean;
}) => {
  const translate = useTranslate();

  return (
    <div className="flex flex-row items-center gap-x-2 py-1 min-h-6">
      {icon}
      <div className="flex flex-wrap gap-x-2 gap-y-0 text-sm">
        {primary}
        {showType ? (
          <WithRecord
            render={(row) =>
              row.type !== "Other" && (
                <span className="text-muted-foreground">
                  {translatePersonalInfoTypeLabel(row.type, translate)}
                </span>
              )
            }
          />
        ) : null}
      </div>
    </div>
  );
};
