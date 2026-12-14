import type { ReactNode } from "react"
import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"

export type BadgeTone = "neutral" | "success" | "warning" | "info" | "attention" | "destructive"
/** The status tones, and the accent: a badge may also draw in the primary colour (a proposed change, a selection). */
export type BadgeAccent = BadgeTone | "primary"
const toneClasses: Record<BadgeAccent, string> = {
  neutral: "data-[tone=neutral]:border-border-raised data-[tone=neutral]:bg-muted/60 data-[tone=neutral]:text-foreground",
  primary: "data-[tone=primary]:border-primary/30 data-[tone=primary]:bg-primary/15 data-[tone=primary]:text-primary-ink",
  success: "data-[tone=success]:border-success/30 data-[tone=success]:bg-success/15 data-[tone=success]:text-success",
  warning: "data-[tone=warning]:border-warning/30 data-[tone=warning]:bg-warning/15 data-[tone=warning]:text-warning",
  info: "data-[tone=info]:border-info/30 data-[tone=info]:bg-info/15 data-[tone=info]:text-info",
  attention: "data-[tone=attention]:border-attention/30 data-[tone=attention]:bg-attention/15 data-[tone=attention]:text-attention",
  destructive: "data-[tone=destructive]:border-destructive/30 data-[tone=destructive]:bg-destructive/15 data-[tone=destructive]:text-destructive",
}

const badgeVariants = cva(
  "group/badge inline-flex w-fit shrink-0 items-center justify-center gap-1 overflow-hidden rounded-sm border border-transparent px-1.5 py-0 type-label whitespace-nowrap transition-all focus-visible:border-ring focus-visible:ring-1 focus-visible:ring-ring/50 has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 [&>svg]:pointer-events-none [&>svg]:size-3!",
  {
    variants: {
      size: { default: "min-h-5", xs: "min-h-4.5" },
      variant: {
        default: "bg-primary text-primary-foreground [a]:hover:bg-primary/80",
        secondary:
          "border-border/60 bg-secondary text-secondary-foreground [a]:hover:bg-secondary/80",
        destructive:
          "border-destructive/30 bg-destructive/15 text-destructive focus-visible:ring-destructive/20 dark:bg-destructive/20 dark:focus-visible:ring-destructive/40 [a]:hover:bg-destructive/20",
        outline:
          "border-border bg-card/60 text-foreground [a]:hover:bg-muted [a]:hover:text-muted-foreground",
        ghost:
          "hover:bg-muted hover:text-muted-foreground dark:hover:bg-muted/50",
        link: "text-primary underline-offset-4 hover:underline",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

const bareToneClasses: Record<BadgeAccent, string> = {
  neutral: "bg-muted-foreground",
  primary: "bg-primary",
  success: "bg-success",
  warning: "bg-warning",
  info: "bg-info",
  attention: "bg-attention",
  destructive: "bg-destructive",
}

function Badge({
  className,
  variant = "default",
  size = "default",
  tone,
  dot = false,
  bare = false,
  children,
  render,
  ...props
}: useRender.ComponentProps<"span"> & VariantProps<typeof badgeVariants> & {
  tone?: BadgeAccent
  dot?: boolean
  /** Render the state mark as a standalone dot (no pill border or fill). */
  bare?: boolean
  children?: ReactNode
}) {
  if (bare) {
    const resolvedTone: BadgeAccent = tone ?? "neutral"
    return useRender({
      defaultTagName: "span",
      props: mergeProps<"span">(
        {
          className: cn(
            "inline-block shrink-0 rounded-full",
            size === "xs" ? "size-1.5" : "size-2",
            bareToneClasses[resolvedTone],
            className
          ),
          children: children ? <span className="sr-only">{children}</span> : undefined,
        },
        props
      ),
      render,
      state: {
        slot: "badge",
        variant: "bare",
        size,
        tone: resolvedTone,
      },
    })
  }
  return useRender({
    defaultTagName: "span",
    props: mergeProps<"span">(
      {
        className: cn(badgeVariants({ variant, size }), tone && toneClasses[tone], className),
        children: <>{dot && <span aria-hidden="true" data-slot="badge-dot" className="size-1.5 shrink-0 rounded-full bg-current" />}{children}</>,
      },
      props
    ),
    render,
    state: {
      slot: "badge",
      variant,
      size,
      tone,
    },
  })
}

export { Badge, badgeVariants }
