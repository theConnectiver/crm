import { useTranslate } from "ra-core";
import { useState, type FormEvent } from "react";
import { IconAction } from "../misc/IconAction";
import { inputClass } from "./RecordForm";
import {
  FIELD_TYPES,
  LINK_TARGETS,
  type CustomObject,
  type ObjectField,
  type ObjectInput,
} from "./objectsApi";

const blankField = (): ObjectField => ({
  key: "",
  label: "",
  type: "text",
  required: false,
  options: null,
  target: null,
});

/** Slug of a French label: "Date d'échéance" gives "date_d_echeance". */
const slug = (label: string): string =>
  label
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .replace(/^(\d)/, "f_$1")
    .slice(0, 40);

/** Definition of a custom object (super-admin): name, labels and typed fields. */
export const ObjectDefinitionForm = ({
  existing,
  onSubmit,
  onCancel,
}: {
  existing?: CustomObject;
  onSubmit: (input: ObjectInput) => Promise<void>;
  onCancel: () => void;
}) => {
  const translate = useTranslate();
  const [label, setLabel] = useState(existing?.label ?? "");
  const [plural, setPlural] = useState(existing?.label_plural ?? "");
  const [fields, setFields] = useState<ObjectField[]>(
    existing?.fields ?? [blankField()],
  );
  const [error, setError] = useState<string | null>(null);
  const locked = new Set(existing?.fields.map((f) => f.key));
  const patch = (i: number, change: Partial<ObjectField>) =>
    setFields((list) =>
      list.map((f, k) => (k === i ? { ...f, ...change } : f)),
    );

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const kept = fields
      .filter((f) => f.label.trim() !== "")
      .map((f) => ({ ...f, key: f.key || slug(f.label) }));
    try {
      await onSubmit({
        key: existing?.key ?? slug(label),
        label,
        label_plural: plural || label,
        fields: kept,
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <label className="flex flex-col gap-1 text-sm font-medium">
        {translate("crm.objects.def.label")}
        <input
          className={inputClass}
          value={label}
          required
          onChange={(e) => setLabel(e.target.value)}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium">
        {translate("crm.objects.def.label_plural")}
        <input
          className={inputClass}
          value={plural}
          onChange={(e) => setPlural(e.target.value)}
        />
      </label>
      <h3 className="text-xs font-semibold text-muted-foreground">
        {translate("crm.objects.def.fields")}
      </h3>
      {fields.map((f, i) => {
        const isLocked = locked.has(f.key);
        return (
          <fieldset
            key={i}
            className="flex flex-wrap items-end gap-2 rounded-md border border-border p-2"
          >
            <input
              aria-label={translate("crm.objects.def.field_label")}
              placeholder={translate("crm.objects.def.field_label")}
              className={`${inputClass} flex-1`}
              value={f.label}
              onChange={(e) => patch(i, { label: e.target.value })}
            />
            <select
              aria-label={translate("crm.objects.def.field_type")}
              className={`${inputClass} w-auto`}
              value={f.type}
              disabled={isLocked}
              onChange={(e) =>
                patch(i, {
                  type: e.target.value as ObjectField["type"],
                  options: null,
                  target: e.target.value === "link" ? "contact" : null,
                })
              }
            >
              {FIELD_TYPES.map((t) => (
                <option key={t} value={t}>
                  {translate(`crm.objects.types.${t}`)}
                </option>
              ))}
            </select>
            {f.type === "link" && (
              <select
                aria-label={translate("crm.objects.def.target")}
                className={`${inputClass} w-auto`}
                value={f.target ?? "contact"}
                disabled={isLocked}
                onChange={(e) =>
                  patch(i, { target: e.target.value as ObjectField["target"] })
                }
              >
                {LINK_TARGETS.map((t) => (
                  <option key={t} value={t}>
                    {translate(`crm.objects.targets.${t}`)}
                  </option>
                ))}
              </select>
            )}
            {f.type === "choice" && (
              <input
                aria-label={translate("crm.objects.def.options")}
                placeholder={translate("crm.objects.def.options")}
                className={`${inputClass} flex-1`}
                value={(f.options ?? []).join(", ")}
                onChange={(e) =>
                  patch(i, {
                    options: e.target.value
                      .split(",")
                      .map((o) => o.trim())
                      .filter(Boolean),
                  })
                }
              />
            )}
            <label className="flex h-10 items-center gap-1 text-sm max-md:h-11">
              <input
                type="checkbox"
                checked={f.required}
                onChange={(e) => patch(i, { required: e.target.checked })}
              />
              {translate("crm.objects.def.required")}
            </label>
            {!isLocked && (
              <IconAction
                action="remove"
                label={translate("crm.objects.def.remove_field")}
                onClick={() => setFields((l) => l.filter((_, k) => k !== i))}
              />
            )}
          </fieldset>
        );
      })}
      <div>
        <IconAction
          action="add"
          label={translate("crm.objects.def.add_field")}
          onClick={() => setFields((l) => [...l, blankField()])}
        />
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex gap-1">
        <IconAction
          action="save"
          type="submit"
          label={translate("crm.objects.save")}
        />
        <IconAction
          action="cancel"
          label={translate("crm.objects.cancel")}
          onClick={onCancel}
        />
      </div>
    </form>
  );
};
