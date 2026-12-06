import { useEffect, type ComponentProps } from "react";
import { toast } from "sonner";

import {
  InputGroup,
  InputGroupInput,
  InputGroupTextarea,
} from "@/components/ui/input-group";
import { cn } from "@/lib/utils";

import type { SettingsAccount } from "./settingsApi";
import { useT } from "./text";

/** The box of a field: it draws the border and carries the focus outline (`:focus-within`). */
const BOX =
  "flex w-full min-w-0 items-center rounded-md border border-input outline-0 focus-within:outline-2 focus-within:outline-ring has-[:disabled]:opacity-50";

/** A native list inside its box: the container shows the focus, not the list. */
export const NativeSelect = ({
  className,
  ...props
}: ComponentProps<"select">) => (
  <div data-slot="field-box" className={cn(BOX, "h-10 max-md:h-11", className)}>
    <select
      className="h-10 max-md:h-11 w-full min-w-0 rounded-md bg-transparent px-3 text-sm outline-0 focus-visible:outline-none"
      {...props}
    />
  </div>
);

/** A one-line text field inside its box. */
export const TextField = (props: ComponentProps<"input">) => (
  <InputGroup>
    <InputGroupInput {...props} />
  </InputGroup>
);

/** A several-line text field inside its box. */
export const TextArea = (props: ComponentProps<"textarea">) => (
  <InputGroup>
    <InputGroupTextarea {...props} />
  </InputGroup>
);

/** Which mailbox a panel acts on; hidden when there is only one. */
export const AccountSelect = ({
  accounts,
  value,
  onChange,
}: {
  accounts: SettingsAccount[];
  value: string;
  onChange: (accountId: string) => void;
}) => {
  const t = useT();
  if (accounts.length < 2) return null;
  return (
    <label className="flex flex-col gap-1.5 text-[13px] font-medium">
      {t("mailbox")}
      <NativeSelect value={value} onChange={(e) => onChange(e.target.value)}>
        {accounts.map((a) => (
          <option key={a.accountId} value={a.accountId}>
            {a.email}
          </option>
        ))}
      </NativeSelect>
    </label>
  );
};

/** One toast slot for save outcomes: a new outcome replaces the one on screen. */
const SAVE_TOAST_ID = "reglages-save";

/**
 * The outcome of the last save. "saved" and "failed" are shown as a toast the
 * moment the state changes (never as text in the section); any other text is
 * a short muted line read out by screen readers. A panel that saves twice in a
 * row sets "idle" first so the second outcome is announced too.
 */
export const SaveStatus = ({
  state,
}: {
  state: "idle" | "saved" | "failed" | string;
}) => {
  const t = useT();
  const saved = t("saved");
  const failed = t("failed");
  useEffect(() => {
    if (state === "saved") toast.success(saved, { id: SAVE_TOAST_ID });
    if (state === "failed") toast.error(failed, { id: SAVE_TOAST_ID });
  }, [state, saved, failed]);
  if (state === "idle" || state === "saved" || state === "failed") return null;
  return (
    <p
      role="status"
      aria-live="polite"
      className="text-[13px] text-muted-foreground"
    >
      {state}
    </p>
  );
};
