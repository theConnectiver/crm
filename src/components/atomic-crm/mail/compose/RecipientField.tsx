import { IconAction } from "../../misc/IconAction";
import { useTranslate } from "ra-core";
import { Link } from "react-router";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import type { Recipient, Suggestion } from "./composeApi";
import { parseAddress } from "./parseAddress";

const MIN_LETTERS = 3;
/** The parts of a pasted list, or null when the text is a single entry. */
const splitPasted = (text: string): string[] | null => {
  if (text.includes("<")) return null;
  const spaced = text
    .trim()
    .split(/[,;\s]+/)
    .filter(Boolean);
  if (spaced.length > 1 && spaced.every((p) => parseAddress(p))) return spaced;
  const marked = text
    .split(/[,;]/)
    .map((p) => p.trim())
    .filter(Boolean);
  return /[,;]/.test(text) && marked.length > 0 ? marked : null;
};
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
  linkOf,
  inputId,
  ariaInvalid = false,
  ariaDescribedBy,
}: {
  label: string;
  value: Recipient[];
  onChange: (next: Recipient[]) => void;
  search: (q: string) => Promise<Suggestion[]>;
  /** Where a recipient's chip leads (a contact record), or undefined for a plain chip. */
  linkOf?: (recipient: Recipient) => string | undefined;
  /** Id of the text input, so a caller can focus it or point an error at it. */
  inputId?: string;
  /** Marks the input invalid when the caller shows an error about it. */
  ariaInvalid?: boolean;
  /** Id of the element that describes the error about this input. */
  ariaDescribedBy?: string;
}) => {
  const translate = useTranslate();
  const id = useId();
  const fieldInputId = inputId ?? `${id}-input`;
  const [text, setText] = useState("");
  const [options, setOptions] = useState<Suggestion[]>([]);
  const [active, setActive] = useState(-1);
  const [open, setOpen] = useState(false);
  const [invalid, setInvalid] = useState<string | null>(null);
  // Texts that were turned into a chip but are not addresses: shown marked,
  // never sent, removable.
  const [bad, setBad] = useState<string[]>([]);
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

  const commitMany = (parts: string[]) => {
    const taken = new Set(value.map((r) => r.email.toLowerCase()));
    const fresh: Recipient[] = [];
    const refused: string[] = [];
    for (const part of parts) {
      const parsed = parseAddress(part);
      if (!parsed) refused.push(part);
      else if (!taken.has(parsed.email.toLowerCase())) {
        taken.add(parsed.email.toLowerCase());
        fresh.push(parsed);
      }
    }
    if (fresh.length > 0) onChange([...value, ...fresh]);
    if (refused.length > 0) {
      setBad((list) => [...list, ...refused.filter((r) => !list.includes(r))]);
      setInvalid(refused[refused.length - 1]!);
    }
    setText("");
    setOptions([]);
    setOpen(false);
  };

  const commitText = (raw: string = text) => {
    const trimmed = raw.trim();
    if (trimmed === "") return;
    const parsed = parseAddress(trimmed);
    if (parsed) add(parsed);
    else {
      setBad((list) => (list.includes(trimmed) ? list : [...list, trimmed]));
      setInvalid(trimmed);
      setText("");
      setOptions([]);
      setOpen(false);
    }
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
    } else if (event.key === " " && parseAddress(text.trim())) {
      // A space ends a complete address; otherwise it is part of a name search.
      event.preventDefault();
      commitText();
    } else if (
      event.key === "Enter" ||
      event.key === "," ||
      event.key === ";"
    ) {
      event.preventDefault();
      const chosen = open ? options[active] : undefined;
      if (chosen) add(chosen);
      else commitText();
    } else if (event.key === "Backspace" && text === "") {
      if (bad.length > 0) setBad((list) => list.slice(0, -1));
      else if (value.length > 0) onChange(value.slice(0, -1));
    }
  };

  const listId = `${id}-list`;
  return (
    <div className="relative">
      <label htmlFor={fieldInputId} className="sr-only">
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
            className="inline-flex max-w-full items-center gap-1 rounded-full border bg-muted py-0.5 pr-0.5 pl-3"
          >
            {linkOf?.(recipient) ? (
              <Link
                to={linkOf(recipient) ?? ""}
                onClick={(event) => event.stopPropagation()}
                className="min-w-0 break-all hover:underline max-md:inline-flex max-md:min-h-11 max-md:items-center"
              >
                {labelOf(recipient)}
              </Link>
            ) : (
              <span className="min-w-0 break-all">{labelOf(recipient)}</span>
            )}
            <IconAction
              action="removeRecipient"
              size="icon-sm"
              label={translate("crm.mail_compose.recipients.remove", {
                address: recipient.email,
              })}
              className="shrink-0 text-muted-foreground"
              onClick={(event) => {
                event.stopPropagation();
                onChange(value.filter((r) => r.email !== recipient.email));
              }}
            />
          </span>
        ))}
        {bad.map((address) => (
          <span
            key={`bad-${address}`}
            data-invalid="true"
            className="inline-flex max-w-full items-center gap-1 rounded-full border border-destructive bg-destructive/10 py-0.5 pr-0.5 pl-3 text-destructive"
          >
            <span className="min-w-0 break-all">{address}</span>
            <IconAction
              action="removeRecipient"
              size="icon-sm"
              label={translate("crm.mail_compose.recipients.remove_invalid", {
                address,
              })}
              className="shrink-0"
              onClick={(event) => {
                event.stopPropagation();
                setBad((list) => list.filter((a) => a !== address));
                setInvalid(null);
              }}
            />
          </span>
        ))}
        <input
          id={fieldInputId}
          ref={input}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={
            active >= 0 ? `${id}-opt-${active}` : undefined
          }
          aria-invalid={invalid !== null || ariaInvalid}
          aria-describedby={ariaDescribedBy}
          className="min-w-40 flex-1 bg-transparent outline-none max-md:min-h-11"
          value={text}
          onChange={(event) => {
            const next = event.target.value;
            setInvalid(null);
            // A pasted list ("a@b.c; d@e.f") becomes one chip per address.
            const parts = splitPasted(next);
            if (parts) {
              commitMany(parts);
              return;
            }
            setText(next);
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
