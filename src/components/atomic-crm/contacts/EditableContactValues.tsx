import { useRef, useState, type KeyboardEvent } from "react";
import { useNotify, useRecordContext, useTranslate, useUpdate } from "ra-core";
import { Phone } from "lucide-react";

import { ActionGlyph, IconAction } from "../misc/IconAction";
import type { Contact } from "../types";
import { toTelHref } from "./ContactPersonalInfo";

export type ValueField = "email_jsonb" | "phone_jsonb";

type Entry = { email?: string; number?: string; type: string };

const KEYS = { email_jsonb: "email", phone_jsonb: "number" } as const;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+$/;

const isValid = (field: ValueField, value: string) =>
  field === "email_jsonb" ? EMAIL_PATTERN.test(value) : value.length > 0;

/** Saves a new list for one field of the contact; the screen shows it once the server accepted it. */
const useSaveValues = (field: ValueField, onSaved: () => void) => {
  const record = useRecordContext<Contact>();
  const notify = useNotify();
  const [update, { isPending }] = useUpdate();
  const save = (next: Entry[]) => {
    if (!record) return;
    update(
      "contacts",
      { id: record.id, data: { [field]: next }, previousData: record },
      {
        mutationMode: "pessimistic",
        onSuccess: onSaved,
        onError: () => notify("crm.hub.panel.save_error", { type: "error" }),
      },
    );
  };
  return { save, isPending };
};

/**
 * Edit in place: Enter or a click away saves, Escape cancels. The container
 * carries the single focus outline, never the field.
 */
const ValueInput = ({
  field,
  initial,
  label,
  onCommit,
  onCancel,
  disabled,
  placeholder,
}: {
  field: ValueField;
  initial: string;
  label: string;
  placeholder?: string;
  onCommit: (value: string) => void;
  onCancel: () => void;
  disabled: boolean;
}) => {
  const [draft, setDraft] = useState(initial);
  const cancelled = useRef(false);
  const commit = () => {
    if (cancelled.current || disabled) return;
    const value = draft.trim();
    if (value === initial) {
      onCancel();
      return;
    }
    onCommit(value);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") commit();
    if (event.key === "Escape") {
      cancelled.current = true;
      onCancel();
    }
  };
  return (
    <div className="flex min-h-11 min-w-0 flex-1 items-center rounded-md outline-0 focus-within:outline-2 focus-within:outline-ring md:min-h-8">
      <input
        autoFocus
        type={field === "email_jsonb" ? "email" : "tel"}
        aria-label={label}
        placeholder={placeholder}
        value={draft}
        disabled={disabled}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={onKeyDown}
        onBlur={commit}
        className="h-full min-h-11 w-full min-w-0 bg-transparent px-2 text-base outline-none md:min-h-8 md:text-sm"
      />
    </div>
  );
};

const ValueRow = ({
  field,
  entries,
  index,
}: {
  field: ValueField;
  entries: Entry[];
  index: number;
}) => {
  const translate = useTranslate();
  const notify = useNotify();
  const contact = useRecordContext<Contact>();
  const [editing, setEditing] = useState(false);
  const [copied, setCopied] = useState(false);
  const { save, isPending } = useSaveValues(field, () => setEditing(false));
  const key = KEYS[field];
  const value = entries[index][key] ?? "";
  const isEmail = field === "email_jsonb";
  const name = translate(
    isEmail ? "crm.hub.panel.email_field" : "crm.hub.panel.phone_field",
  );

  if (editing) {
    return (
      <div className="flex items-center gap-2">
        <ValueInput
          field={field}
          initial={value}
          label={name}
          disabled={isPending}
          onCancel={() => setEditing(false)}
          onCommit={(next) => {
            if (!isValid(field, next)) {
              notify("crm.hub.panel.save_error", { type: "error" });
              return;
            }
            save(
              entries.map((entry, i) =>
                i === index ? { ...entry, [key]: next } : entry,
              ),
            );
          }}
        />
      </div>
    );
  }
  return (
    <div className="flex items-center gap-2">
      {isEmail ? (
        <ActionGlyph action="markUnread" className="size-4 shrink-0" />
      ) : (
        <Phone aria-hidden="true" className="size-4 shrink-0" />
      )}
      <a
        className="flex min-h-11 min-w-0 flex-1 items-center text-sm md:min-h-8"
        href={isEmail ? `mailto:${value}` : toTelHref(value)}
        data-call={isEmail ? undefined : contact?.id}
      >
        <span className="truncate underline hover:no-underline">{value}</span>
      </a>
      {isEmail ? (
        <IconAction
          action={copied ? "copied" : "copy"}
          label={translate("crm.common.copy")}
          onClick={() => {
            navigator.clipboard.writeText(value).then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            });
          }}
        />
      ) : null}
      <IconAction
        action="edit"
        label={translate(
          isEmail ? "crm.hub.panel.edit_email" : "crm.hub.panel.edit_phone",
        )}
        onClick={() => setEditing(true)}
      />
    </div>
  );
};

/** The phone numbers or the addresses of the contact, each editable in place. */
export const EditableContactValues = ({ field }: { field: ValueField }) => {
  const record = useRecordContext<Contact>();
  if (!record) return null;
  const entries = ((record[field] ?? []) as Entry[]).filter(
    (entry) => entry[KEYS[field]],
  );
  return (
    <div className="flex flex-col">
      {entries.map((_, index) => (
        <ValueRow key={index} field={field} entries={entries} index={index} />
      ))}
    </div>
  );
};

/**
 * The input opened by the "+" of the Infos section: a value with an "@" is an
 * address, anything else a phone number. Enter saves, Escape or a click away
 * with nothing typed closes it.
 */
export const AddContactValue = ({ onClose }: { onClose: () => void }) => {
  const record = useRecordContext<Contact>();
  const translate = useTranslate();
  const notify = useNotify();
  const [update, { isPending }] = useUpdate();
  if (!record) return null;

  const add = (value: string) => {
    const field: ValueField = value.includes("@")
      ? "email_jsonb"
      : "phone_jsonb";
    if (!isValid(field, value)) {
      notify("crm.hub.panel.save_error", { type: "error" });
      return;
    }
    const entry = { [KEYS[field]]: value, type: "Other" };
    update(
      "contacts",
      {
        id: record.id,
        data: { [field]: [...(record[field] ?? []), entry] },
        previousData: record,
      },
      {
        mutationMode: "pessimistic",
        onSuccess: onClose,
        onError: () => notify("crm.hub.panel.save_error", { type: "error" }),
      },
    );
  };

  return (
    <ValueInput
      field="phone_jsonb"
      initial=""
      label={translate("crm.hub.panel.add_value_field")}
      placeholder={translate("crm.hub.panel.add_value_field")}
      disabled={isPending}
      onCancel={onClose}
      onCommit={add}
    />
  );
};
