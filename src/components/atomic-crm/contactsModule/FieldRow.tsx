import { useInput } from "ra-core";
import { useId, useState } from "react";

/**
 * A labelled text input bound to the form. The wrapper is the field (border,
 * 40 px, 44 px below 768 px) and carries the single focus outline; the input inside has none. It
 * keeps what the person typed as text and hands the parsed value to the form,
 * so a trailing comma or space survives while typing.
 */
export const FieldRow = ({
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
    <div className="flex flex-col gap-1.5">
      <label
        htmlFor={id}
        className="text-[13px] font-medium text-muted-foreground"
      >
        {label}
      </label>
      <div className="flex items-center min-h-10 max-md:min-h-11 px-3 rounded-[10px] border border-input bg-background transition-colors hover:border-brand/40 focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-ring">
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
          className="flex-1 min-w-0 bg-transparent text-sm outline-none border-0 min-h-9 max-md:min-h-11"
        />
      </div>
    </div>
  );
};
