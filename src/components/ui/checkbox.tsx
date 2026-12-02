"use client"

import { Checkbox as CheckboxPrimitive } from "@base-ui/react/checkbox"
import { cn } from "@/lib/utils"

import { CheckIcon } from "lucide-react"

function Checkbox({ className, ...props }: CheckboxPrimitive.Root.Props) {
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      className={cn(
        "peer relative flex size-5 shrink-0 max-md:size-11 max-md:-m-3 max-md:border-0 max-md:data-checked:bg-transparent max-md:dark:data-checked:bg-transparent max-md:before:absolute max-md:before:size-5 max-md:before:rounded-[4px] max-md:before:border max-md:before:border-input max-md:aria-invalid:before:border-destructive max-md:data-checked:before:border-primary max-md:data-checked:before:bg-primary max-md:after:hidden max-md:focus-visible:outline-0 max-md:focus-visible:before:outline-2 max-md:focus-visible:before:outline-offset-2 max-md:focus-visible:before:outline-ring items-center justify-center rounded-[4px] border border-input outline-0 group-has-disabled/field:opacity-50 group-has-[:focus-visible]/field-label:not-data-checked:border-input after:absolute after:-inset-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring data-disabled:cursor-not-allowed data-disabled:opacity-50 aria-invalid:border-destructive aria-invalid:aria-checked:border-primary data-checked:border-primary data-checked:bg-primary data-checked:text-primary-foreground group-has-[:focus-visible]/field-label:data-checked:border-primary dark:data-checked:bg-primary",
        className
      )}
      {...props}
    >
      <CheckboxPrimitive.Indicator
        data-slot="checkbox-indicator"
        className="grid place-content-center text-current transition-none max-md:relative [&>svg]:size-4"
      >
        <CheckIcon />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  )
}

export { Checkbox }
