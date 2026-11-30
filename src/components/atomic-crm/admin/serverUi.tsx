import { Check, Copy } from "lucide-react";
import { useTranslate } from "ra-core";
import { useState, type ComponentProps, type ReactNode } from "react";

import { messageOf } from "./serverFormat";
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
      className="h-full w-full min-w-0 border-0 bg-transparent px-3 text-sm outline-none focus-visible:outline-none shadow-none"
      {...props}
    />
  </InputGroup>
);

/** The first error among several mutations or queries, shown as an alert. */
export const ErrorLine = ({ error }: { error: unknown }) =>
  error ? (
    <p role="alert" className="text-sm text-destructive">
      {messageOf(error)}
    </p>
  ) : null;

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
