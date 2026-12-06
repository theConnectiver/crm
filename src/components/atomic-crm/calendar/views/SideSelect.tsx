import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

/**
 * One labelled choice of the side column (account, time zone), full width,
 * 44 px high on a phone. The name is the control's accessible name; the
 * visible caption above it is decoration. `native` renders a plain `<select>`
 * (the account picker: accessible, native picker on phones); otherwise the kit
 * `Select`.
 */
export const SideSelect = ({
  label,
  value,
  items,
  onChange,
  native = false,
}: {
  label: string;
  value: string;
  items: { value: string; label: string }[];
  onChange: (value: string) => void;
  native?: boolean;
}) => (
  <div className="flex flex-col gap-1 text-xs">
    <span aria-hidden="true" className="font-semibold">
      {label}
    </span>
    {native ? (
      <select
        aria-label={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 max-md:h-11"
      >
        {items.map((item) => (
          <option key={item.value} value={item.value}>
            {item.label}
          </option>
        ))}
      </select>
    ) : (
      <Select
        value={value}
        items={items}
        onValueChange={(next) => {
          if (next) onChange(next);
        }}
      >
        <SelectTrigger aria-label={label} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    )}
  </div>
);
