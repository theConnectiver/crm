import { X } from "lucide-react";
import { useTranslate } from "ra-core";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import type { Recipient, Suggestion } from "./composeApi";
import { parseAddress } from "./parseAddress";

const MIN_LETTERS = 3;
const labelOf = (r: Recipient): string =>
  r.name ? `${r.name} <${r.email}>` : r.email;

/**
 * A list of recipients with suggestions from the shared address book, from
 * three letters. The container carries the border and the focus ring; the
 * recipients are plain text with a remove button, not boxes of their own.
 */
export const RecipientField = ({
  label,
  value,
  onChange,
  search,
}: {
  label: string;
  value: Recipient[];
  onChange: (next: Recipient[]) => void;
  search: (q: string) => Promise<Suggestion[]>;
}) => {
  const translate = useTranslate();
  const id = useId();
  const [text, setText] = useState("");
  const [options, setOptions] = useState<Suggestion[]>([]);
  const [active, setActive] = useState(-1);
  const [open, setOpen] = useState(false);
  const [invalid, setInvalid] = useState<string | null>(null);
  const asked = useRef(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const q = text.trim();
    if (q.length < MIN_LETTERS) {
      asked.current += 1;
      setOptions([]);
      setOpen(false);
      return;
    }
    const ticket = ++asked.current;
    const timer = setTimeout(() => {
      search(q)
        .then((found) => {
          // An older answer never replaces a newer one.
          if (ticket !== asked.current) return;
          const taken = new Set(value.map((r) => r.email.toLowerCase()));
          const fresh = found.filter((s) => !taken.has(s.email.toLowerCase()));
          setOptions(fresh);
          setActive(-1);
          setOpen(fresh.length > 0);
        })
        .catch(() => {
          if (ticket === asked.current) setOpen(false);
        });
    }, 150);
    return () => clearTimeout(timer);
  }, [text, search, value]);

  const add = (recipient: Recipient) => {
    const known = value.some(
      (r) => r.email.toLowerCase() === recipient.email.toLowerCase(),
    );
    if (!known) onChange([...value, recipient]);
    setText("");
    setOptions([]);
    setOpen(false);
    setInvalid(null);
  };

  const commitText = () => {
    if (text.trim() === "") return;
    const parsed = parseAddress(text);
    if (parsed) add(parsed);
    else setInvalid(text.trim());
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown" && options.length > 0) {
      event.preventDefault();
      setOpen(true);
      setActive((a) => (a + 1) % options.length);
    } else if (event.key === "ArrowUp" && options.length > 0) {
      event.preventDefault();
      setActive((a) => (a <= 0 ? options.length - 1 : a - 1));
    } else if (event.key === "Escape" && open) {
      // Closing the suggestions must not also close the composer around them.
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    } else if (
      event.key === "Enter" ||
      event.key === "," ||
      event.key === ";"
    ) {
      event.preventDefault();
      const chosen = open ? options[active] : undefined;
      if (chosen) add(chosen);
      else commitText();
    } else if (event.key === "Backspace" && text === "" && value.length > 0) {
      onChange(value.slice(0, -1));
    }
  };

  const listId = `${id}-list`;
  return (
    <div className="relative">
      <label htmlFor={`${id}-input`} className="sr-only">
        {label}
      </label>
      <div
        className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 border-b px-4 py-1 text-sm focus-within:outline-2 focus-within:-outline-offset-2 focus-within:outline-ring"
        onClick={() => input.current?.focus()}
      >
        <span aria-hidden="true" className="w-12 text-muted-foreground">
          {label}
        </span>
        {value.map((recipient) => (
          <span
            key={recipient.email}
            className="inline-flex items-center gap-1"
          >
            {labelOf(recipient)}
            <button
              type="button"
              className="inline-flex shrink-0 items-center justify-center rounded-sm text-muted-foreground outline-none hover:text-foreground focus-visible:underline max-md:size-11"
              aria-label={translate("crm.mail_compose.recipients.remove", {
                address: recipient.email,
              })}
              onClick={(event) => {
                event.stopPropagation();
                onChange(value.filter((r) => r.email !== recipient.email));
              }}
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          </span>
        ))}
        <input
          id={`${id}-input`}
          ref={input}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={
            active >= 0 ? `${id}-opt-${active}` : undefined
          }
          aria-invalid={invalid !== null}
          className="min-w-40 flex-1 bg-transparent outline-none max-md:min-h-11"
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setInvalid(null);
          }}
          onKeyDown={onKeyDown}
          onBlur={() => {
            setOpen(false);
            commitText();
          }}
        />
      </div>
      {open && (
        <ul
          id={listId}
          role="listbox"
          aria-label={translate("crm.mail_compose.recipients.suggestions")}
          className="absolute z-20 mt-1 max-h-60 w-full overflow-auto rounded-md border bg-popover py-1 text-sm text-popover-foreground shadow-md"
        >
          {options.map((option, index) => (
            <li
              key={option.email}
              id={`${id}-opt-${index}`}
              role="option"
              aria-selected={index === active}
              className="cursor-default px-2.5 py-1.5 aria-selected:bg-muted"
              onMouseDown={(event) => {
                event.preventDefault();
                add(option);
              }}
            >
              {labelOf(option)}
            </li>
          ))}
        </ul>
      )}
      {invalid !== null && (
        <p role="alert" className="px-4 py-1 text-sm text-destructive">
          {translate("crm.mail_compose.recipients.invalid", {
            address: invalid,
          })}
        </p>
      )}
    </div>
  );
};
