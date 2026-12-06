import { useId } from "react";

import { IconAction } from "../misc/IconAction";
import { formatNumber, useSystemText } from "./hooks";

type Props = {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  /** How the value is written; the French number format by default. */
  format?: (value: number) => string;
  onChange: (value: number) => void;
};

/**
 * A 56 px row: the label on the left, then minus, the value and plus on the
 * right. A press asks for the next value (kept between min and max) and the
 * caller saves it at once. There is no text field, so nothing can be mistyped.
 */
export const StepperRow = ({
  label,
  value,
  min,
  max,
  step,
  format = formatNumber,
  onChange,
}: Props) => {
  const t = useSystemText();
  const labelId = useId();
  return (
    <div
      data-slot="stepper-row"
      className="flex min-h-14 w-full items-center justify-between gap-3 py-2"
    >
      <span id={labelId} className="min-w-0 text-sm font-medium">
        {label}
      </span>
      <div
        role="group"
        aria-labelledby={labelId}
        className="flex shrink-0 items-center gap-1"
      >
        <IconAction
          action="decrease"
          label={t("stepper.decrease", "Decrease: %{label}", { label })}
          disabled={value <= min}
          onClick={() => onChange(Math.max(min, value - step))}
        />
        <output className="min-w-14 text-center text-sm font-medium tabular-nums">
          {format(value)}
        </output>
        <IconAction
          action="increase"
          label={t("stepper.increase", "Increase: %{label}", { label })}
          disabled={value >= max}
          onClick={() => onChange(Math.min(max, value + step))}
        />
      </div>
    </div>
  );
};
