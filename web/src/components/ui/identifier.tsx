import * as React from "react"
import { cn } from "cn"

/** A code/path identifier keeps its surrounding size and leading. */
function Identifier({ className, ...props }: React.ComponentProps<"code">) {
  return <code data-slot="identifier" className={cn("type-identifier", className)} {...props} />
}

export { Identifier }
