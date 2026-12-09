import { Suspense } from "react";
import { SequenceEnrollments } from "../root/lazyScreens";
import {
  Form,
  useGetOne,
  useNotify,
  useTranslate,
  useUpdate,
  type Identifier,
} from "ra-core";
import type { FieldValues } from "react-hook-form";
import { useEffect, useRef } from "react";

import { OrganizationInput, OwnerInput } from "../ownership/OwnerInput";
import type { Contact, Ownership } from "../types";
import { Avatar } from "./Avatar";
import { fullName } from "./contactName";
import { FieldRow } from "./FieldRow";
import { IconAction, IconActionLink } from "../misc/IconAction";

type ContactRecord = Contact & Ownership;

const normalizeText = (value: string) => value.trim() || null;

/**
 * "a@x.org, b@y.org" -> entries. An address already on the card keeps its
 * type; a new one is "Work".
 */
const parseEntries =
  <K extends "email" | "number">(
    key: K,
    existing: ({ type: string } & Record<K, string>)[] = [],
  ) =>
  (text: string) =>
    text
      .split(/[,;\n]/)
      .map((part) => part.trim())
      .filter(Boolean)
      .map((value) => ({
        [key]: value,
        type: existing.find((e) => e[key] === value)?.type ?? "Work",
      }));

/** Card of one contact: the form is always open, there is no read-only mode to switch out of. */
export const ContactCard = ({ id }: { id: Identifier }) => {
  const translate = useTranslate();
  const notify = useNotify();
  const { data: contact } = useGetOne<ContactRecord>("contacts", { id });
  const [update, { isPending }] = useUpdate();
  const heading = useRef<HTMLHeadingElement>(null);
  const isLoaded = contact != null;
  useEffect(() => {
    if (isLoaded) heading.current?.focus();
  }, [isLoaded]);
  if (!contact) return null;

  const save = (values: Partial<ContactRecord>) =>
    update(
      "contacts",
      {
        id,
        data: {
          first_name: normalizeText(values.first_name ?? ""),
          last_name: normalizeText(values.last_name ?? ""),
          email_jsonb: values.email_jsonb ?? [],
          phone_jsonb: values.phone_jsonb ?? [],
          owner_id: values.owner_id ?? null,
          organization_id: values.organization_id ?? null,
        },
        previousData: contact,
      },
      {
        onSuccess: () => notify("crm.contacts_module.saved"),
        onError: () =>
          notify("crm.contacts_module.save_error", { type: "error" }),
      },
    );

  return (
    <div className="flex flex-col gap-6 max-w-[720px]">
      <div className="flex flex-wrap items-center gap-4">
        <Avatar name={fullName(contact)} size={64} />
        <div className="min-w-40 flex-1">
          <h2
            ref={heading}
            tabIndex={-1}
            className="text-[22px] leading-tight font-semibold tracking-tight outline-none"
          >
            {fullName(contact)}
          </h2>
          {contact.title && (
            <div className="text-sm text-muted-foreground">{contact.title}</div>
          )}
        </div>
        <IconActionLink
          action="open"
          variant="outline"
          to={`/contacts/${id}/show`}
          label={translate("crm.contacts_module.open_in_crm")}
        />
      </div>
      <Form
        record={contact}
        onSubmit={(values: FieldValues) =>
          void save(values as Partial<ContactRecord>)
        }
        className="flex flex-col gap-4 rounded-2xl border border-border/60 bg-card p-5 shadow-xs max-md:p-4"
      >
        <FieldRow
          source="first_name"
          label={translate("crm.contacts_module.first_name")}
        />
        <FieldRow
          source="last_name"
          label={translate("crm.contacts_module.last_name")}
        />
        <FieldRow
          source="email_jsonb"
          inputMode="email"
          label={translate("crm.contacts_module.email")}
          hint={translate("crm.contacts_module.list_hint")}
          format={(list: ContactRecord["email_jsonb"] = []) =>
            (list ?? []).map((e) => e.email).join(", ")
          }
          parse={parseEntries("email", contact.email_jsonb ?? [])}
        />
        <FieldRow
          source="phone_jsonb"
          inputMode="tel"
          label={translate("crm.contacts_module.phone")}
          hint={translate("crm.contacts_module.list_hint")}
          format={(list: ContactRecord["phone_jsonb"] = []) =>
            (list ?? []).map((p) => p.number).join(", ")
          }
          parse={parseEntries("number", contact.phone_jsonb ?? [])}
        />
        <OrganizationInput />
        <OwnerInput />
        <div>
          <IconAction
            action="save"
            variant="default"
            label={translate("ra.action.save")}
            type="submit"
            disabled={isPending}
          />
        </div>
      </Form>
      <Suspense fallback={null}>
        <SequenceEnrollments target={{ contactId: Number(id) }} />
      </Suspense>
    </div>
  );
};
