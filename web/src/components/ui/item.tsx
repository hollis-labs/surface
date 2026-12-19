import * as React from "react"
import { mergeProps } from "@base-ui/react/merge-props"
import { useRender } from "@base-ui/react/use-render"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"

import { Separator } from "@/components/ui/separator"

function ItemGroup({ className, density = "default", ...props }: React.ComponentProps<"div"> & { density?: "default" | "dense" }) {
  return (
    <div
      role="list"
      data-slot="item-group"
      data-density={density}
      className={cn(
        "group/item-group flex w-full flex-col gap-4 has-data-[size=sm]:gap-2.5 has-data-[size=xs]:gap-2 data-[density=dense]:gap-0 has-data-[size=dense]:gap-0",
        className
      )}
      {...props}
    />
  )
}

function ItemSeparator({
  className,
  ...props
}: React.ComponentProps<typeof Separator>) {
  return (
    <Separator
      data-slot="item-separator"
      orientation="horizontal"
      className={cn("my-2", className)}
      {...props}
    />
  )
}

const itemVariants = cva(
  "group/item flex w-full flex-wrap items-center rounded-md border text-left type-chrome disabled:pointer-events-none disabled:opacity-50 transition-colors duration-100 outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 [a]:transition-colors [a]:hover:bg-muted",
  {
    variants: {
      variant: {
        default: "border-transparent",
        outline: "border-border",
        muted: "border-transparent bg-muted/50",
      },
      size: {
        dense: "min-h-6.5 gap-2 px-1.5 py-0.5",
        default: "min-h-10.5 gap-2.5 px-3 py-2",
        sm: "min-h-10.5 gap-2.5 px-3 py-2",
        xs: "gap-2 px-2.5 py-2 in-data-[slot=dropdown-menu-content]:p-0",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Item({
  className,
  variant = "default",
  size = "default",
  render,
  as = "div",
  selected,
  ...props
}: useRender.ComponentProps<"div"> & VariantProps<typeof itemVariants> & { selected?: boolean; as?: "div" | "button" | "a"; href?: string; type?: "button" | "submit" | "reset"; disabled?: boolean }) {
  return useRender({
    defaultTagName: "div",
    props: mergeProps<"div">(
      {
        className: cn(
          itemVariants({ variant, size, className }),
          selected &&
            "bg-accent text-primary"
        ),
        "aria-pressed": as === "button" ? selected : undefined,
        "aria-current": as === "a" && selected ? "page" : undefined,
      },
      props
    ),
    render: render ?? (as === "div" ? undefined : React.createElement(as, as === "button" ? { type: "button" } : undefined)),
    state: {
      slot: "item",
      variant,
      size,
      selected,
    },
  })
}

function NavigationBranch({ children }: { children: React.ReactNode }) {
  return <div data-slot="navigation-branch" className="mb-0.5 ml-4 flex flex-col gap-0.5 border-l border-border pl-[calc(.75rem-1px)]">{children}</div>
}

type NavigationRowProps = {
  lead?: React.ReactNode
  meta?: React.ReactNode
  detail?: React.ReactNode
  actions?: React.ReactNode
  selected?: boolean
  secondary?: boolean
} & (
  | (Omit<React.ComponentProps<"button">, "className"> & { href?: never })
  | (Omit<React.ComponentProps<"a">, "className"> & { href: string })
)

/** A real link when href is set, otherwise a button. Sibling actions keep their own focus and gestures. */
function NavigationRow({ lead, children, meta, detail, actions, selected, secondary, ...control }: NavigationRowProps) {
  const shared = {
    "data-slot": "navigation-row",
    "aria-current": selected,
    className: cn("grid min-h-navigation-row min-w-0 w-full items-center gap-x-2 rounded-md px-1.5 py-1 text-left type-chrome disabled:pointer-events-none disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:outline-none",
      lead ? "grid-cols-[20px_minmax(0,1fr)_auto]" : "grid-cols-[minmax(0,1fr)_auto]",
      detail && "min-h-navigation-detail", secondary && !selected && "font-normal",
      actions && "pointer-coarse:min-h-11",
      selected ? "bg-accent text-primary" : "hover:bg-muted"),
  }
  const content = (
    <>
      {lead && <span className="grid size-[20px] place-items-center">{lead}</span>}
      <span className="flex min-w-0 items-baseline gap-1.5">{children}</span>
      {meta && <span className={cn("inline-flex shrink-0 items-center gap-1 type-label whitespace-nowrap text-muted-foreground tabular-nums",
          actions && "group-hover/nav:invisible group-focus-within/nav:invisible group-has-[[data-popup-open]]/nav:invisible")}>{meta}</span>}
      {detail && <span className={cn("line-clamp-2 type-label text-muted-foreground", lead ? "col-[2/-1]" : "col-span-full")}>{detail}</span>}
    </>
  )
  return (
    <div className="group/nav relative min-w-0 shrink-0 pointer-coarse:flex pointer-coarse:items-start">
      {control.href !== undefined
        ? <a {...control} {...shared}>{content}</a>
        : <button {...control} type="button" {...shared}>{content}</button>}
      {actions && <div className="pointer-events-none absolute top-0 right-0 flex h-7 items-center pointer-coarse:static pointer-coarse:h-11 pointer-coarse:shrink-0 pointer-coarse:opacity-100 pointer-coarse:pointer-events-auto rounded-md bg-sidebar opacity-0 group-hover/nav:pointer-events-auto group-hover/nav:opacity-100 group-focus-within/nav:pointer-events-auto group-focus-within/nav:opacity-100 has-[[data-popup-open]]:pointer-events-auto has-[[data-popup-open]]:opacity-100">{actions}</div>}
    </div>
  )
}

const itemMediaVariants = cva(
  "flex shrink-0 items-center justify-center gap-2 group-has-data-[slot=item-description]/item:translate-y-0.5 group-has-data-[slot=item-description]/item:self-start [&_svg]:pointer-events-none",
  {
    variants: {
      variant: {
        default: "bg-transparent",
        icon: "[&_svg:not([class*='size-'])]:size-4",
        image:
          "size-10 overflow-hidden rounded-sm group-data-[size=sm]/item:size-8 group-data-[size=xs]/item:size-6 [&_img]:size-full [&_img]:object-cover",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

function ItemMedia({
  className,
  variant = "default",
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof itemMediaVariants>) {
  return (
    <div
      data-slot="item-media"
      data-variant={variant}
      className={cn(itemMediaVariants({ variant, className }))}
      {...props}
    />
  )
}

function ItemContent({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="item-content"
      className={cn(
        "flex flex-1 flex-col gap-1 group-data-[size=xs]/item:gap-0 group-data-[size=dense]/item:gap-0 [&+[data-slot=item-content]]:flex-none",
        className
      )}
      {...props}
    />
  )
}

function ItemTitle({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="item-title"
      className={cn(
        "line-clamp-1 flex w-fit items-center gap-2 type-chrome underline-offset-4 group-data-[size=dense]/item:block group-data-[size=dense]/item:max-w-full group-data-[size=dense]/item:truncate",
        className
      )}
      {...props}
    />
  )
}

function ItemDescription({ className, ...props }: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="item-description"
      className={cn(
        "line-clamp-2 text-left type-body text-muted-foreground [&>a]:underline [&>a]:underline-offset-4 [&>a:hover]:text-primary",
        className
      )}
      {...props}
    />
  )
}

/** One trailing slot on a row: a right-aligned tabular figure, age, quiet picker, or single chip. */
function ItemTrailing({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="item-trailing"
      className={cn(
        "ml-auto flex shrink-0 items-center gap-1.5 text-right type-label text-muted-foreground tabular-nums",
        className
      )}
      {...props}
    />
  )
}

function ItemActions({
  className,
  reveal = "always",
  ...props
}: React.ComponentProps<"div"> & {
  /** "hover" keeps row actions quiet until pointer hover, keyboard focus inside the row, or touch/narrow. */
  reveal?: "always" | "hover"
}) {
  return (
    <div
      data-slot="item-actions"
      data-reveal={reveal}
      className={cn(
        "flex shrink-0 items-center gap-1",
        reveal === "hover" &&
          "opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/item:opacity-100 [@media(hover:hover)]:group-focus-within/item:opacity-100 transition-opacity",
        className
      )}
      {...props}
    />
  )
}

function ItemHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="item-header"
      className={cn(
        "flex basis-full items-center justify-between gap-2",
        className
      )}
      {...props}
    />
  )
}

function ItemFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="item-footer"
      className={cn(
        "flex basis-full items-center justify-between gap-2",
        className
      )}
      {...props}
    />
  )
}

export {
  NavigationBranch,
  NavigationRow,
  Item,
  ItemMedia,
  ItemContent,
  ItemTrailing,
  ItemActions,
  ItemGroup,
  ItemSeparator,
  ItemTitle,
  ItemDescription,
  ItemHeader,
  ItemFooter,
}
