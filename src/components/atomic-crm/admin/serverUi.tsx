import { Check, Copy } from "lucide-react";
import { useTranslate } from "ra-core";
import { useState, type ComponentProps, type ReactNode } from "react";

import { useErrorText } from "../providers/commons/errors";
import { Button } from "@/components/ui/button";
import {
  InputGroup,
  InputGroupInput,
  InputGroupTextarea,
} from "@/components/ui/input-group";

// Fields of this screen: the container (an input group) carries the single
// focus outline (`:focus-within`); the control inside draws none.
export const TextField = ({ className, ...props }: ComponentProps<"input">) => (
  <InputGroup className={className}>
    <InputGroupInput {...props} />
  </InputGroup>
);

export const TextAreaField = ({
  className,
  ...props
}: ComponentProps<"textarea">) => (
  <InputGroup className={className}>
    <InputGroupTextarea {...props} />
  </InputGroup>
);

export const SelectField = ({
  className,
  ...props
}: ComponentProps<"select">) => (
  <InputGroup className={className}>
    <select
      data-slot="input-group-control"
      className="h-10 max-md:h-11 w-full min-w-0 border-0 bg-transparent px-3 text-sm outline-none focus-visible:outline-none shadow-none"
      {...props}
    />
  </InputGroup>
);

/** The first error among several mutations or queries, shown as an alert. */
export const ErrorLine = ({ error }: { error: unknown }) => {
  const errorText = useErrorText();
  return error ? (
    <p role="alert" className="text-sm text-destructive">
      {errorText(error)}
    </p>
  ) : null;
};

/** A titled block separated from the previous one by a rule, no frame. */
export const Section = ({
  id,
  title,
  note,
  children,
}: {
  id: string;
  title: string;
  note?: string;
  children: ReactNode;
}) => (
  <section
    aria-labelledby={id}
    className="flex flex-col gap-3 border-t pt-5 first:border-t-0 first:pt-0"
  >
    <div className="flex flex-col gap-1">
      <h2 id={id} className="text-base font-semibold">
        {title}
      </h2>
      {note ? <p className="text-xs text-muted-foreground">{note}</p> : null}
    </div>
    {children}
  </section>
);

/** Copies a value to the clipboard; says so, or says it could not. */
export const CopyButton = ({
  value,
  label,
}: {
  value: string;
  label: string;
}) => {
  const translate = useTranslate();
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setState("copied");
    } catch {
      setState("failed");
    }
  };
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      aria-label={label}
      onClick={copy}
    >
      {state === "copied" ? <Check /> : <Copy />}
      {state === "copied"
        ? translate("crm.server.dns.copied")
        : translate("crm.server.dns.copy")}
    </Button>
  );
};

/** Table class: below 768 px each row becomes a stacked block, cells labelled by `data-label`. */
export const STACKED_TABLE =
  "max-md:block max-md:[&_thead]:sr-only max-md:[&_tbody]:block max-md:[&_tr]:flex max-md:[&_tr]:flex-col max-md:[&_tr]:gap-1 max-md:[&_tr]:py-3 max-md:[&_td]:block max-md:[&_td]:p-0 max-md:[&_td]:whitespace-normal max-md:[&_td]:break-all max-md:[&_td]:before:mr-2 max-md:[&_td]:before:text-xs max-md:[&_td]:before:text-muted-foreground max-md:[&_td]:before:content-[attr(data-label)]";

/** Tab bar that wraps onto several lines instead of scrolling or cutting a label. */
export const WRAPPING_TABS =
  "h-auto w-full flex-wrap justify-start group-data-horizontal/tabs:h-auto";
