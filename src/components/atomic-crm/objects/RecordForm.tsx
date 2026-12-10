import { useGetList, useTranslate, type RaRecord } from "ra-core";
import { useState, type FormEvent } from "react";
import { IconAction } from "../misc/IconAction";
import { LINK_ROUTES, type CustomObject, type ObjectField } from "./objectsApi";

export const inputClass =
  "h-10 w-full rounded-md border border-border bg-background px-2 text-sm max-md:h-11";

type Values = Record<string, unknown>;

const LinkSelect = ({
  field,
  value,
  onChange,
}: {
  field: ObjectField;
  value: unknown;
  onChange: (v: number | null) => void;
}) => {
  const resource = LINK_ROUTES[field.target!];
  const { data = [] } = useGetList<RaRecord>(resource, {
    pagination: { page: 1, perPage: 200 },
    sort: { field: "id", order: "DESC" },
  });
  const name = (r: RaRecord) =>
    field.target === "contact"
      ? `${r["first_name"] ?? ""} ${r["last_name"] ?? ""}`.trim()
      : String(r["name"] ?? r["id"]);
  return (
    <select
      id={`f-${field.key}`}
      className={inputClass}
      value={typeof value === "number" ? String(value) : ""}
      onChange={(e) =>
        onChange(e.target.value === "" ? null : Number(e.target.value))
      }
    >
      <option value="" />
      {data.map((r) => (
        <option key={String(r["id"])} value={String(r["id"])}>
          {name(r)}
        </option>
      ))}
    </select>
  );
};

const FieldInput = ({
  field,
  value,
  onChange,
}: {
  field: ObjectField;
  value: unknown;
  onChange: (v: unknown) => void;
}) => {
  const id = `f-${field.key}`;
  switch (field.type) {
    case "choice":
      return (
        <select
          id={id}
          className={inputClass}
          value={typeof value === "string" ? value : ""}
          onChange={(e) => onChange(e.target.value || null)}
        >
          <option value="" />
          {field.options?.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>
      );
    case "link":
      return <LinkSelect field={field} value={value} onChange={onChange} />;
    case "number":
      return (
        <input
          id={id}
          type="number"
          step="any"
          className={inputClass}
          value={typeof value === "number" ? value : ""}
          onChange={(e) =>
            onChange(e.target.value === "" ? null : Number(e.target.value))
          }
        />
      );
    case "date":
      return (
        <input
          id={id}
          type="date"
          className={inputClass}
          value={typeof value === "string" ? value : ""}
          onChange={(e) => onChange(e.target.value || null)}
        />
      );
    default:
      return (
        <input
          id={id}
          className={inputClass}
          value={typeof value === "string" ? value : ""}
          onChange={(e) => onChange(e.target.value)}
        />
      );
  }
};

/** The create and edit form of any custom object, drawn from its field list. */
export const RecordForm = ({
  object,
  initial,
  onSubmit,
  onCancel,
}: {
  object: CustomObject;
  initial?: Values;
  onSubmit: (values: Values) => Promise<void>;
  onCancel: () => void;
}) => {
  const translate = useTranslate();
  const [values, setValues] = useState<Values>(initial ?? {});
  const [error, setError] = useState<string | null>(null);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    try {
      await onSubmit(values);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      {object.fields.map((f) => (
        <div key={f.key} className="flex flex-col gap-1">
          <label htmlFor={`f-${f.key}`} className="text-sm font-medium">
            {f.label}
            {f.required ? " *" : ""}
          </label>
          <FieldInput
            field={f}
            value={values[f.key]}
            onChange={(v) => setValues((s) => ({ ...s, [f.key]: v }))}
          />
        </div>
      ))}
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
