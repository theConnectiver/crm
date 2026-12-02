import { useTranslate } from "ra-core";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { Identity } from "../compose/composeApi";
import { paneControlFocus } from "../paneFocus";

const labelOf = ({ name, email }: Identity): string =>
  name ? `${name} <${email}>` : email;

/**
 * The sender of a message: one of the identities the server lists for the
 * mailbox, never a free address. With a single identity there is nothing to
 * choose, so the address is shown as text.
 */
export const IdentityPicker = ({
  identities,
  value,
  onChange,
}: {
  identities: Identity[];
  value: string;
  onChange: (identityId: string) => void;
}) => {
  const translate = useTranslate();
  const label = translate("crm.mail_compose.identity");
  const current = identities.find((i) => i.id === value) ?? identities[0];

  if (identities.length <= 1) {
    return (
      <p className="border-b px-4 py-3 text-sm break-words">
        <span className="text-muted-foreground">{label} : </span>
        {current ? labelOf(current) : ""}
      </p>
    );
  }
  const items = identities.map((i) => ({ value: i.id, label: labelOf(i) }));
  return (
    <Select
      value={value}
      onValueChange={(next) => next && onChange(next)}
      items={items}
    >
      <SelectTrigger
        aria-label={label}
        className={`h-11 w-full min-w-0 rounded-none border-0 border-b px-4 shadow-none *:data-[slot=select-value]:min-w-0 *:data-[slot=select-value]:truncate ${paneControlFocus}`}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {identities.map((i) => (
          <SelectItem key={i.id} value={i.id}>
            {labelOf(i)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
};
