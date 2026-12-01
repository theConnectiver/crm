import { useNotify, useTranslate, useUpdate } from "ra-core";
import { useState, type KeyboardEvent } from "react";
import type { Contact } from "../types";
import type { ContactGridColumn } from "./contactGrid";

interface EditableCellProps {
  contact: Contact;
  field: NonNullable<ContactGridColumn["editField"]>;
  /** Catalogue key of the column, for the accessible name of the edit field. */
  labelKey: string;
}

/**
 * A text cell that edits in place: Enter or a click away saves through the API,
 * Escape cancels. The cell shows the new value only once the server accepted it.
 */
export const EditableCell = ({
  contact,
  field,
  labelKey,
}: EditableCellProps) => {
  const translate = useTranslate();
  const notify = useNotify();
  const [update, { isPending }] = useUpdate();
  const [draft, setDraft] = useState<string | null>(null);
  const value = (contact[field] as string | null | undefined) ?? "";
  const name = translate(labelKey);

  const commit = () => {
    if (draft === null || isPending) return;
    if (draft === value) {
      setDraft(null);
      return;
    }
    update(
      "contacts",
      {
        id: contact.id,
        data: { [field]: draft === "" ? null : draft },
        previousData: contact,
      },
      {
        mutationMode: "pessimistic",
        onSuccess: () => setDraft(null),
        onError: () => notify("crm.contact_grid.save_error", { type: "error" }),
      },
    );
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") commit();
    if (event.key === "Escape") setDraft(null);
  };

  if (draft === null) {
    return (
      <button
        type="button"
        className="-mx-2 min-h-11 w-full cursor-text md:min-h-9 rounded-md px-2 text-left outline-0 hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-ring"
        aria-label={translate("crm.contact_grid.edit_cell", {
          column: name,
          value,
        })}
        onClick={() => setDraft(value)}
      >
        {value || <span className="text-muted-foreground">—</span>}
      </button>
    );
  }

  return (
    // The container carries the single focus outline, never the field.
    <div
      data-testid="grid-cell-editor"
      className="-mx-2 flex min-h-11 items-center rounded-md px-2 outline-0 md:min-h-9 focus-within:outline-2 focus-within:outline-ring"
    >
      <input
        autoFocus
        type="text"
        aria-label={name}
        value={draft}
        disabled={isPending}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={onKeyDown}
        onBlur={commit}
        className="min-h-11 w-full bg-transparent text-base outline-none md:min-h-9 md:text-sm"
      />
    </div>
  );
};
