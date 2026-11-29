import { cn } from "cn"

function Kbd({ className, size = "default", ...props }: React.ComponentProps<"kbd"> & { size?: "xs" | "default" }) {
  return (
    <kbd
      data-slot="kbd"
      data-size={size}
      className={cn(
        "pointer-events-none inline-flex w-fit items-center justify-center gap-1 rounded-sm bg-muted px-1 type-meta text-muted-foreground select-none in-data-[slot=tooltip-content]:bg-background/20 in-data-[slot=tooltip-content]:text-background dark:in-data-[slot=tooltip-content]:bg-background/10 [&_svg:not([class*='size-'])]:size-3",
        size === "xs" ? "min-h-4 min-w-4" : "min-h-5 min-w-5",
        className
      )}
      {...props}
    />
  )
}

function KbdGroup({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <kbd
      data-slot="kbd-group"
      className={cn("inline-flex items-center gap-1", className)}
      {...props}
    />
  )
}

export { Kbd, KbdGroup }
