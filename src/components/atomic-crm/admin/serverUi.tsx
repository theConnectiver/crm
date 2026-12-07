import {
  useState,
  type ComponentProps,
  type FormEvent,
  type ReactNode,
} from "react";
import { useTranslate } from "ra-core";
import type { LucideIcon } from "lucide-react";

import { useErrorText } from "../providers/commons/errors";
import { DrawerTitle } from "@/components/ui/drawer";
import {
  InputGroup,
  InputGroupInput,
  InputGroupTextarea,
} from "@/components/ui/input-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { FormDrawer } from "../misc/FormDrawer";
import { EmptyState } from "../misc/EmptyState";
import { IconAction } from "../misc/IconAction";
import { Skeleton } from "@/components/ui/skeleton";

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

// Still used by the queue filter and the DKIM panel (other parcels).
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

export type Choice = { value: string; label: string };

/**
 * A choice among a few named options, drawn with the kit's list box (never a
 * native select). `label` is the accessible name of the control; it is also
 * written above it unless `showLabel` is false. The hint (a required message)
 * sits below.
 */
export const ChoiceSelect = ({
  label,
  value,
  options,
  onValueChange,
  showLabel = true,
  hint,
  className,
}: {
  label: string;
  value: string;
  options: Choice[];
  onValueChange: (value: string) => void;
  showLabel?: boolean;
  hint?: ReactNode;
  className?: string;
}) => (
  <div className={cn("flex flex-col gap-1", className)}>
    {showLabel ? (
      <span aria-hidden="true" className="text-sm">
        {label}
      </span>
    ) : null}
    <Select
      value={value}
      items={options}
      onValueChange={(next) => {
        if (typeof next === "string") onValueChange(next);
      }}
    >
      <SelectTrigger aria-label={label} className="w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
    {hint}
  </div>
);

/** A labelled field: the label wraps the control, the hint sits below it. */
export const FieldBlock = ({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: ReactNode;
  children: ReactNode;
}) => (
  <div className="flex flex-col gap-1">
    <label className="flex flex-col gap-1 text-sm">
      {label}
      {children}
    </label>
    {hint}
  </div>
);

/** Inline message under a required field left empty: nothing is sent. */
export const RequiredHint = ({ show }: { show: boolean }) => {
  const translate = useTranslate();
  return show ? (
    <p role="alert" className="text-sm text-destructive">
      {translate("crm.admin.required")}
    </p>
  ) : null;
};

/** Same minimum as the server (access-control review). */
export const MIN_PASSWORD = 15;

/** Live hint under a password field: shown once something is typed and it is too short. */
export const PasswordHint = ({ value }: { value: string }) => {
  const translate = useTranslate();
  return value.length > 0 && value.length < MIN_PASSWORD ? (
    <p role="alert" className="text-sm text-destructive">
      {translate("crm.admin.accounts.password_too_short", {
        min: MIN_PASSWORD,
      })}
    </p>
  ) : null;
};

/** The first error among several mutations or queries, shown as an alert. */
export const ErrorLine = ({ error }: { error: unknown }) => {
  const errorText = useErrorText();
  return error ? (
    <p role="alert" className="text-sm text-destructive">
      {errorText(error)}
    </p>
  ) : null;
};

/**
 * A create sheet: a side sheet on desktop, a bottom sheet on a phone. The
 * title, the fields, the server error and one "Enregistrer" icon at the foot.
 * The submit is never greyed out for an empty field: the caller shows an
 * inline message and sends nothing (`onSubmit` decides).
 */
export const AdminCreateSheet = ({
  open,
  onOpenChange,
  title,
  error,
  pending,
  onSubmit,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  error: unknown;
  pending: boolean;
  onSubmit: () => void;
  children: ReactNode;
}) => {
  const translate = useTranslate();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSubmit();
  };
  return (
    <FormDrawer open={open} onOpenChange={onOpenChange}>
      <form
        noValidate
        onSubmit={submit}
        className="min-h-0 flex-1 flex flex-col"
      >
        <div className="box-content h-14 shrink-0 flex items-center pl-4 pr-13 border-b">
          <DrawerTitle className="min-w-0 flex-1 truncate text-xl font-semibold">
            {title}
          </DrawerTitle>
        </div>
        {/* pb-4! overrides the bottom padding Base UI's VirtualKeyboardProvider
            adds to the focused field's scroller (same as misc/CreateSheet). */}
        <div className="flex-1 overflow-y-auto scroll-pb-4 flex flex-col gap-4 p-4 pb-4!">
          {children}
          <ErrorLine error={error} />
        </div>
        <div className="mt-auto border-t flex p-4">
          <IconAction
            action="save"
            variant="default"
            label={translate("crm.admin.save")}
            type="submit"
            disabled={pending}
            className="h-12 min-h-11 w-full"
          />
        </div>
      </form>
    </FormDrawer>
  );
};

/** The one raised surface of this screen: a tile. Never put a tile inside a tile. */
export const TILE =
  "rounded-2xl border border-border/60 bg-card shadow-xs motion-safe:transition-shadow";

/** Page header: a tinted icon chip, a tight 28 px title and its subtitle. `action` sits at the right. */
export const PageHeader = ({
  icon: Icon,
  title,
  subtitle,
  action,
}: {
  icon: LucideIcon;
  title: string;
  subtitle: string;
  action?: ReactNode;
}) => (
  <header
    data-slot="page-header"
    className="flex flex-wrap items-center justify-between gap-4"
  >
    <div className="flex min-w-0 items-center gap-4">
      <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-brand-soft text-brand-strong">
        <Icon aria-hidden="true" className="size-6" />
      </span>
      <div className="flex min-w-0 flex-col gap-0.5">
        <h1 className="text-[28px] leading-tight font-semibold tracking-tight max-md:text-2xl">
          {title}
        </h1>
        <p className="text-sm text-muted-foreground">{subtitle}</p>
      </div>
    </div>
    {action}
  </header>
);

/** Round initials chip used as the avatar of a domain, a list or a service row. */
export const InitialChip = ({ name }: { name: string }) => (
  <span
    aria-hidden="true"
    className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-sm font-semibold text-brand-strong uppercase"
  >
    {name.trim().charAt(0) || "?"}
  </span>
);

/** Empty state of a panel: the shared chip layout with this screen's icon and sentence. */
export const ServerEmpty = ({
  icon,
  children,
  action,
}: {
  icon: LucideIcon;
  children: string;
  action?: ComponentProps<typeof EmptyState>["action"];
}) => <EmptyState icon={icon} title={children} action={action} />;

/** Loading skeleton for a list: `rows` placeholder rows of the real row height. */
export const RowsSkeleton = ({ rows = 3 }: { rows?: number }) => (
  <div aria-hidden="true" data-slot="rows-skeleton" className="flex flex-col">
    {Array.from({ length: rows }, (_, i) => (
      <div key={i} className="flex items-center gap-3 py-3">
        <Skeleton className="size-10 rounded-xl" />
        <div className="flex flex-1 flex-col gap-2">
          <Skeleton className="h-4 w-1/3" />
          <Skeleton className="h-3 w-1/2" />
        </div>
      </div>
    ))}
  </div>
);

/** A titled tile. `flat` drops the surface when the section already sits inside a tile. `action` sits at the right of the title. */
export const Section = ({
  id,
  title,
  note,
  action,
  flat = false,
  children,
}: {
  id: string;
  title: string;
  note?: string;
  action?: ReactNode;
  flat?: boolean;
  children: ReactNode;
}) => (
  <section
    aria-labelledby={id}
    className={cn(
      "flex min-w-0 flex-col gap-3",
      flat ? "border-t pt-5 first:border-t-0 first:pt-0" : cn(TILE, "p-5"),
    )}
  >
    <div className="flex items-start justify-between gap-2">
      <div className="flex min-w-0 flex-col gap-1">
        <h2 id={id} className="text-base font-semibold tracking-tight">
          {title}
        </h2>
        {note ? <p className="text-xs text-muted-foreground">{note}</p> : null}
      </div>
      {action}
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
    <IconAction
      action={state === "copied" ? "copied" : "copy"}
      variant="outline"
      label={label}
      type="button"
      onClick={copy}
    />
  );
};

/** Table class: below 768 px each row becomes a stacked block, cells labelled by `data-label`. */
export const STACKED_TABLE =
  "max-md:block max-md:[&_thead]:sr-only max-md:[&_tbody]:block max-md:[&_tr]:flex max-md:[&_tr]:flex-col max-md:[&_tr]:gap-1 max-md:[&_tr]:py-3 max-md:[&_td]:block max-md:[&_td]:p-0 max-md:[&_td]:whitespace-normal max-md:[&_td]:break-all max-md:[&_td]:before:mr-2 max-md:[&_td]:before:text-xs max-md:[&_td]:before:text-muted-foreground max-md:[&_td]:before:content-[attr(data-label)]";

/** Tab bar that wraps onto several lines instead of scrolling or cutting a label. */
export const WRAPPING_TABS =
  "h-auto w-full flex-wrap justify-start group-data-horizontal/tabs:h-auto [&_[data-slot=tabs-indicator]]:bg-brand";
