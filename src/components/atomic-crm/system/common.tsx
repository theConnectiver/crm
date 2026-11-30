import type { ReactNode } from "react";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

import { fieldClass, useFailureText, useSystemText } from "./hooks";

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
    <input
      type="number"
      step={step}
      className={fieldClass}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  </label>
);
