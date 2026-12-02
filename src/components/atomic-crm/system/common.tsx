import type { ComponentProps, ReactNode } from "react";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

import { useFailureText, useSystemText } from "./hooks";

export const Failure = ({ error }: { error: unknown }) => {
  const failure = useFailureText();
  return (
    <p role="alert" className="text-sm text-error">
      {failure(error)}
    </p>
  );
};

export const Loading = () => {
  const t = useSystemText();
  return (
    <p role="status" className="py-6 text-[13px] text-muted-foreground">
      {t("loading", "Loading…")}
    </p>
  );
};

/** A section: a rule above, a title, then its content. No frame, no card. */
export const Section = ({
  title,
  children,
  first = false,
}: {
  title: string;
  children: ReactNode;
  first?: boolean;
}) => (
  <section
    className={`flex min-w-0 flex-col gap-3.5 ${first ? "" : "border-t border-border pt-5"}`}
  >
    <h2 className="text-base font-semibold">{title}</h2>
    {children}
  </section>
);

/** Underlined sub-tabs over one panel. */
export function SubTabs<V extends string>({
  label,
  value,
  options,
  onChange,
  children,
}: {
  label: string;
  value: V;
  options: { value: V; label: string }[];
  onChange: (value: V) => void;
  children?: ReactNode;
}) {
  return (
    <Tabs value={value} onValueChange={(next) => onChange(String(next) as V)}>
      <TabsList
        aria-label={label}
        className="w-full justify-start overflow-x-auto"
      >
        {options.map((o) => (
          <TabsTrigger key={o.value} value={o.value} className="flex-none">
            {o.label}
          </TabsTrigger>
        ))}
      </TabsList>
      {children !== undefined && (
        <TabsContent value={value} className="pt-4">
          {children}
        </TabsContent>
      )}
    </Tabs>
  );
}

/** Label and native checkbox on one 44 px line. */
export const CheckField = ({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) => (
  <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm">
    <input
      type="checkbox"
      className="size-5 shrink-0 accent-primary"
      checked={checked}
      onChange={(event) => onChange(event.target.checked)}
    />
    <span>{label}</span>
  </label>
);

export const NumberField = ({
  label,
  value,
  onChange,
  step = 1,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  step?: number;
}) => (
  <label className="flex min-w-0 flex-col gap-1.5 text-[13px] font-medium">
    {label}
    <InputBox
      type="number"
      step={step}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  </label>
);

// One surface: the container carries the focus outline, the control inside
// carries none.
const boxClass =
  "flex h-10 max-md:h-11 w-full min-w-0 items-center rounded-md border border-input bg-transparent focus-within:outline-2 focus-within:outline-ring";
const innerClass =
  "h-10 max-md:h-11 w-full min-w-0 bg-transparent px-3 text-sm outline-0";

export const InputBox = (props: ComponentProps<"input">) => (
  <div data-slot="field" className={boxClass}>
    <input {...props} className={innerClass} />
  </div>
);

export const SelectBox = ({ children, ...props }: ComponentProps<"select">) => (
  <div data-slot="field" className={boxClass}>
    <select {...props} className={innerClass}>
      {children}
    </select>
  </div>
);

/**
 * Class for a table that becomes a stacked list below 768 px: each row is a
 * block and each cell shows its column name (its `data-label`) before the value.
 */
export const STACKED_TABLE =
  "max-md:block max-md:[&_tbody]:block max-md:[&_thead]:sr-only max-md:[&_th]:block max-md:[&_th]:w-px max-md:[&_tr]:block max-md:[&_tr]:border-b max-md:[&_tr]:py-2 max-md:[&_td]:flex max-md:[&_td]:justify-between max-md:[&_td]:gap-3 max-md:[&_td]:border-0 max-md:[&_td]:py-1 max-md:[&_td]:text-right max-md:[&_td]:before:shrink-0 max-md:[&_td]:before:text-left max-md:[&_td]:before:text-xs max-md:[&_td]:before:text-muted-foreground max-md:[&_td]:before:content-[attr(data-label)]";
