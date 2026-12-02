import * as React from "react"
import { Input as InputPrimitive } from "@base-ui/react/input"
import { cn } from "cn"

function Input({ className, type, controlSize = "default", ...props }: React.ComponentProps<"input"> & { controlSize?: "xs" | "default" }) {
  return (
    <InputPrimitive
      type={type}
      data-slot="input"
      data-control-size={controlSize}
      className={cn(
        "w-full min-w-0 rounded-md border border-input bg-transparent px-2.5 py-0 type-body transition-colors outline-none file:inline-flex file:h-6 file:border-0 file:bg-transparent file:type-chrome file:text-foreground placeholder:text-muted-foreground focus-visible:border-focus-line focus-visible:ring-0 disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-input/50 disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-0 dark:bg-input/30 dark:disabled:bg-input/80",
        controlSize === "xs" ? "min-h-6" : "min-h-8",
        className
      )}
      {...props}
    />
  )
}

export { Input }
