import {
  Form,
  useGetList,
  useInput,
  useGetOne,
  useNotify,
  useTranslate,
  useUpdate,
  type Identifier,
} from "ra-core";
import type { FieldValues } from "react-hook-form";
import { useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

import { OrganizationInput, OwnerInput } from "../ownership/OwnerInput";
import { OwnershipLine } from "../ownership/OwnershipFilters";
import type { Contact, Ownership } from "../types";

type ContactRecord = Contact & Ownership;

const PAGE_SIZE = 50;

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

/**
 * A text input bound to the form, flat (underline only): the container carries
 * the focus ring. It keeps what the person typed as text and hands the parsed
 * value to the form, so a trailing comma or space survives while typing.
 */
const FlatInput = ({
  source,
  label,
  inputMode,
  hint,
  format = (value) => value ?? "",
  parse = (text) => text,
}: {
  source: string;
  label: string;
  inputMode?: "email" | "tel";
  hint?: string;
  format?: (value: any) => string;
  parse?: (text: string) => any;
}) => {
  const id = useId();
  const { field } = useInput({ source });
  const [text, setText] = useState(() => format(field.value));
  return (
    <>
      <label htmlFor={id} className="text-muted-foreground self-center">
        {label}
      </label>
      <input
        id={id}
        name={field.name}
        ref={field.ref}
        onBlur={field.onBlur}
        type="text"
        inputMode={inputMode}
        value={text}
        title={hint}
        onChange={(event) => {
          setText(event.target.value);
          field.onChange(parse(event.target.value));
        }}
        className="w-full bg-transparent text-sm outline-none border-0 border-b py-1"
      />
    </>
  );
};

const fullName = (c: Pick<Contact, "first_name" | "last_name">) =>
  [c.first_name, c.last_name].filter(Boolean).join(" ") || "-";

/**
 * Contacts module: list, search and card of the shared address book. It reads
 * and writes through the same `contacts` resource as the CRM contact screens,
 * so both always show the same card. Names, e-mails and phones are saved to
 * Stalwart first (C3); owner and organization stay in the CRM.
 */
export const ContactsModule = () => {
  const translate = useTranslate();
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Identifier | null>(null);
  const searchId = useId();
  const q = search.trim();
  const { data: contacts = [], isPending } = useGetList<ContactRecord>(
    "contacts",
    {
      pagination: { page: 1, perPage: PAGE_SIZE },
      sort: { field: "last_name", order: "ASC" },
      filter: q ? { q } : {},
    },
  );

  return (
    <Card className="flex-row gap-0 p-0 overflow-hidden min-h-96">
      <div className="w-80 shrink-0 border-r flex flex-col focus-within:ring-2 focus-within:ring-inset focus-within:ring-ring">
        <div className="p-3 border-b flex flex-col gap-1">
          <label htmlFor={searchId} className="text-sm font-medium">
            {translate("crm.contacts_module.search")}
          </label>
          <input
            id={searchId}
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={translate("crm.contacts_module.search_hint")}
            className="w-full bg-transparent text-sm outline-none"
          />
          <p
            role="status"
            aria-live="polite"
            className="text-xs text-muted-foreground"
          >
            {isPending
              ? ""
              : contacts.length === 0
                ? translate("crm.contacts_module.no_result")
                : translate("crm.contacts_module.count", {
                    smart_count: contacts.length,
                  })}
          </p>
        </div>
        <ul
          aria-label={translate("crm.contacts_module.list")}
          className="overflow-y-auto"
        >
          {contacts.map((contact) => (
            <li key={contact.id}>
              <button
                type="button"
                onClick={() => setSelected(contact.id)}
                aria-current={contact.id === selected ? "true" : undefined}
                className="relative w-full text-left px-4 py-2 hover:bg-muted/50 aria-[current=true]:bg-muted aria-[current=true]:[&_.name]:font-semibold outline-none before:absolute before:inset-y-0 before:left-0 before:w-1 focus-visible:before:bg-foreground focus-visible:[&_.name]:underline"
              >
                <div className="name text-sm font-medium">
                  {fullName(contact)}
                </div>
                <OwnershipLine
                  ownerEmail={contact.owner_email}
                  organizationName={contact.organization_name}
                  isDraft={contact.is_draft === 1}
                />
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div className="grow p-6">
        {selected == null ? (
          <p className="text-sm text-muted-foreground">
            {translate("crm.contacts_module.pick")}
          </p>
        ) : (
          <ContactCard key={selected} id={selected} />
        )}
      </div>
    </Card>
  );
};

const ContactCard = ({ id }: { id: Identifier }) => {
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
    <div className="flex flex-col gap-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2
            ref={heading}
            tabIndex={-1}
            className="text-xl font-semibold outline-none"
          >
            {fullName(contact)}
          </h2>
          {contact.title && (
            <div className="text-sm text-muted-foreground">{contact.title}</div>
          )}
        </div>
        <Link
          to={`/contacts/${id}/show`}
          className="text-sm underline underline-offset-4"
        >
          {translate("crm.contacts_module.open_in_crm")}
        </Link>
      </div>
      <Form
        record={contact}
        onSubmit={(values: FieldValues) =>
          void save(values as Partial<ContactRecord>)
        }
        className="flex flex-col gap-3 max-w-md [&_[role=combobox]]:rounded-none [&_[role=combobox]]:border-0 [&_[role=combobox]]:border-b [&_[role=combobox]]:bg-transparent [&_[role=combobox]]:shadow-none [&_[role=combobox]]:ring-0 dark:[&_[role=combobox]]:bg-transparent focus-within:ring-2 focus-within:ring-ring"
      >
        <div className="grid grid-cols-[8rem_1fr] gap-x-3 gap-y-2 text-sm">
          <FlatInput
            source="first_name"
            label={translate("crm.contacts_module.first_name")}
          />
          <FlatInput
            source="last_name"
            label={translate("crm.contacts_module.last_name")}
          />
          <FlatInput
            source="email_jsonb"
            inputMode="email"
            label={translate("crm.contacts_module.email")}
            hint={translate("crm.contacts_module.list_hint")}
            format={(list: ContactRecord["email_jsonb"] = []) =>
              (list ?? []).map((e) => e.email).join(", ")
            }
            parse={parseEntries("email", contact.email_jsonb ?? [])}
          />
          <FlatInput
            source="phone_jsonb"
            inputMode="tel"
            label={translate("crm.contacts_module.phone")}
            hint={translate("crm.contacts_module.list_hint")}
            format={(list: ContactRecord["phone_jsonb"] = []) =>
              (list ?? []).map((p) => p.number).join(", ")
            }
            parse={parseEntries("number", contact.phone_jsonb ?? [])}
          />
        </div>
        <OrganizationInput />
        <OwnerInput />
        <div>
          <Button type="submit" disabled={isPending}>
            {translate("ra.action.save")}
          </Button>
        </div>
      </Form>
    </div>
  );
};
