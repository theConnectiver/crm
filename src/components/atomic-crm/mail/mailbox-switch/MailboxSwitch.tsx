import { useTranslate } from "ra-core";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { paneControlFocus } from "../paneFocus";
import type { MailAccount } from "./mailApi";

/**
 * Mailbox switcher of the mail module. The server lists only the accounts the
 * user may open, so a plain user gets one entry and sees nothing; the
 * super-admin gets every CRM user. No confirmation: a pick switches at once.
 */
export const MailboxSwitch = ({
  accounts,
  value,
  onChange,
}: {
  accounts: MailAccount[];
  /** Selected account id. */
  value: string;
  onChange: (accountId: string) => void;
}) => {
  const translate = useTranslate();
  if (accounts.length <= 1) return null;

  const items = accounts.map(({ accountId, email }) => ({
    value: accountId,
    label: email,
  }));

  return (
    <Select
      value={value}
      onValueChange={(next) => next && onChange(next)}
      items={items}
    >
      <SelectTrigger
        aria-label={translate("crm.mail.mailbox_switch.label")}
        className={`w-full ${paneControlFocus}`}
      >
        <SelectValue>
          {(accountId: string | null) => {
            const email = items.find((i) => i.value === accountId)?.label;
            return <span title={email}>{email}</span>;
          }}
        </SelectValue>
      </SelectTrigger>
      <SelectContent align="start">
        {accounts.map(({ accountId, email }) => (
          <SelectItem key={accountId} value={accountId}>
            {email}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
};
