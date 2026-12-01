type RoundButtonProps = {
  color: string;
  label: string;
  selected: boolean;
  handleClick(): void;
};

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
    className={`w-8 h-8 rounded-full inline-block m-1 transition-all ${
      selected ? "ring-2 ring-foreground ring-offset-1" : ""
    }`}
    style={{ backgroundColor: color }}
    onClick={handleClick}
  />
);
