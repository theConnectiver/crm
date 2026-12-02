"use client"

import { Switch as SwitchPrimitive } from "@base-ui/react/switch"
import { cn } from "@/lib/utils"

function Switch({
  className,
  size = "default",
  ...props
}: SwitchPrimitive.Root.Props & {
  size?: "sm" | "default"
}) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      data-size={size}
      className={cn(
        "max-md:data-[size=default]:h-11 max-md:data-[size=default]:w-11 max-md:data-[size=default]:-mx-1.5 max-md:data-[size=default]:-my-[12.8px] max-md:data-[size=default]:px-[7px] max-md:data-[size=default]:before:inset-x-1.5 max-md:data-[size=default]:before:h-[18.4px] max-md:data-[size=sm]:h-11 max-md:data-[size=sm]:w-11 max-md:data-[size=sm]:-mx-2.5 max-md:data-[size=sm]:-my-[15px] max-md:data-[size=sm]:px-[11px] max-md:data-[size=sm]:before:inset-x-2.5 max-md:data-[size=sm]:before:h-[14px] max-md:border-0 max-md:shadow-none max-md:data-checked:bg-transparent max-md:data-unchecked:bg-transparent max-md:dark:data-unchecked:bg-transparent max-md:before:absolute max-md:before:top-1/2 max-md:before:-translate-y-1/2 max-md:before:rounded-full max-md:before:shadow-xs max-md:data-checked:before:bg-primary max-md:data-unchecked:before:bg-input max-md:dark:data-unchecked:before:bg-input/80 max-md:after:hidden peer group/switch relative inline-flex shrink-0 items-center rounded-full border border-transparent shadow-xs transition-all outline-none group-has-[:focus-visible]/field-label:border-transparent group-has-[:focus-visible]/field-label:ring-0 after:absolute after:-inset-x-3 after:-inset-y-2 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 data-[size=default]:h-[18.4px] data-[size=default]:w-[32px] data-[size=sm]:h-[14px] data-[size=sm]:w-[24px] dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 data-checked:bg-primary data-unchecked:bg-input dark:data-unchecked:bg-input/80 data-disabled:cursor-not-allowed data-disabled:opacity-50",
        className
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className="pointer-events-none relative block rounded-full bg-background ring-0 transition-transform group-data-[size=default]/switch:size-4 group-data-[size=sm]/switch:size-3 group-data-[size=default]/switch:data-checked:translate-x-[calc(100%-2px)] group-data-[size=sm]/switch:data-checked:translate-x-[calc(100%-2px)] dark:data-checked:bg-primary-foreground group-data-[size=default]/switch:data-unchecked:translate-x-0 group-data-[size=sm]/switch:data-unchecked:translate-x-0 dark:data-unchecked:bg-foreground"
      />
    </SwitchPrimitive.Root>
  )
}

export { Switch }
