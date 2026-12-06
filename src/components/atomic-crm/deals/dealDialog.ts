import { useRef } from "react";

// A phone needs a 44 px close target; the shared dialog draws it smaller.
export const dealDialogClass =
  "sm:max-w-2xl max-md:**:data-[slot=dialog-close]:size-[44px]";

/**
 * Neutral initial focus for a deal dialog: the dialog itself takes the focus
 * (it has no outline), so no link or icon shows a focus ring and no tooltip
 * opens when the sheet appears. Pass `ref` and `initialFocus` to DialogContent.
 */
export const useNeutralDialogFocus = () => {
  const ref = useRef<HTMLDivElement>(null);
  return { ref, initialFocus: () => ref.current };
};
