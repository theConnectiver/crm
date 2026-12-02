type RoundButtonProps = {
  color: string;
  label: string;
  selected: boolean;
  handleClick(): void;
};

// The hit area is 44 px below 768 px (touch target), the drawn dot stays 32 px.
export const RoundButton = ({
  color,
  label,
  handleClick,
  selected,
}: RoundButtonProps) => (
  <button
    type="button"
    aria-label={label}
    aria-pressed={selected}
    className="inline-flex items-center justify-center size-11 md:size-8 m-0.5 md:m-1 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
    onClick={handleClick}
  >
    <span
      aria-hidden="true"
      className={`block size-8 rounded-full transition-all ${
        selected ? "ring-2 ring-foreground ring-offset-1" : ""
      }`}
      style={{ backgroundColor: color }}
    />
  </button>
);
