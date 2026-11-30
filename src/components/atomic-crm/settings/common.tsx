import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";

import type { SettingsAccount } from "./settingsApi";
import { useT } from "./text";

/** A native list, drawn like the text fields (40 px, one outline on focus). */
export const NativeSelect = ({
  className,
  ...props
}: ComponentProps<"select">) => (
  <select
    className={cn(
      "h-10 w-full min-w-0 rounded-md border border-input bg-transparent px-3 text-sm outline-0 focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50",
      className,
    )}
    {...props}
  />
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

/** The outcome of the last save, read out by screen readers. */
export const SaveStatus = ({
  state,
}: {
  state: "idle" | "saved" | "failed" | string;
}) => {
  const t = useT();
  return (
    <p
      role="status"
      aria-live="polite"
      className={cn(
        "text-[13px]",
        state === "failed" ? "text-destructive" : "text-muted-foreground",
      )}
    >
      {state === "saved" && t("saved")}
      {state === "failed" && t("failed")}
      {state !== "saved" && state !== "failed" && state !== "idle" && state}
    </p>
  );
};
