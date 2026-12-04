import * as React from "react"
import { Input as InputPrimitive } from "@base-ui/react/input"
import { cn } from "@/lib/utils"

// The bare control: no border, no outline. Fields that already sit in a
// container (InputGroup) use it directly so the container carries the focus.
function InputControl({
  className,
  type,
  ...props
}: React.ComponentProps<"input">) {
  return (
    <InputPrimitive
      type={type}
      data-slot="input"
      className={cn(
        "h-10 max-md:h-11 w-full min-w-0 rounded-md border border-input bg-transparent px-3 py-1 text-[16px] md:text-sm outline-0 file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive",
        className
      )}
      {...props}
    />
  )
}

// The field: one surface (the border) that carries the single 2 px focus
// outline through :focus-within; the inner control draws neither.
// `className` styles the control, as it always did; `fieldClassName` styles the
// surface around it.
function Input({
  className,
  fieldClassName,
  type,
  ...props
}: React.ComponentProps<"input"> & { fieldClassName?: string }) {
  if (type === "hidden") return <InputControl type={type} {...props} />
  return (
    <span
      data-slot="input-field"
      className={cn(
        "flex h-10 max-md:h-11 w-full min-w-0 items-center rounded-md border border-input bg-transparent outline-0 focus-within:outline-2 focus-within:outline-ring has-[[aria-invalid=true]]:border-destructive has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50",
        fieldClassName
      )}
    >
      <InputControl
        type={type}
        className={cn(
          "h-full flex-1 rounded-none border-0 outline-none aria-invalid:border-0",
          className
        )}
        {...props}
      />
    </span>
  )
}

export { Input, InputControl }
