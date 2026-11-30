import {
  Form,
  useGetList,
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

const fullName = (c: Pick<Contact, "first_name" | "last_name">) =>
  [c.first_name, c.last_name].filter(Boolean).join(" ") || "-";

/**
 * Contacts module: list, search and card of the shared address book. It reads
 * and writes through the same `contacts` resource as the CRM contact screens,
 * so both always show the same card.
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
      <dl className="grid grid-cols-[8rem_1fr] gap-y-1 text-sm">
        <dt className="text-muted-foreground">
          {translate("crm.contacts_module.email")}
        </dt>
        <dd>
          {(contact.email_jsonb ?? []).map((e) => e.email).join(", ") || "-"}
        </dd>
        <dt className="text-muted-foreground">
          {translate("crm.contacts_module.phone")}
        </dt>
        <dd>
          {(contact.phone_jsonb ?? []).map((p) => p.number).join(", ") || "-"}
        </dd>
      </dl>
      <Form
        record={contact}
        onSubmit={(values: FieldValues) =>
          void save(values as Partial<ContactRecord>)
        }
        className="flex flex-col gap-3 max-w-md [&_[role=combobox]]:rounded-none [&_[role=combobox]]:border-0 [&_[role=combobox]]:border-b [&_[role=combobox]]:bg-transparent [&_[role=combobox]]:shadow-none [&_[role=combobox]]:ring-0 dark:[&_[role=combobox]]:bg-transparent focus-within:ring-2 focus-within:ring-ring"
      >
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
