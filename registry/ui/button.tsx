import { Button as ButtonPrimitive } from "@base-ui/react/button"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"

const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center rounded-md border border-transparent bg-clip-padding type-chrome whitespace-nowrap transition-all outline-none select-none focus-visible:border-ring focus-visible:ring-1 focus-visible:ring-ring/50 active:not-aria-[haspopup]:translate-y-px disabled:pointer-events-none disabled:opacity-50 aria-disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-1 aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-3.5",
  {
    variants: {
      variant: {
        bar: "text-muted-foreground hover:bg-accent hover:text-foreground data-[on=true]:bg-accent data-[on=true]:text-primary aria-pressed:bg-accent aria-pressed:text-primary",
        tab: "rounded-none border-b-transparent text-muted-foreground hover:text-foreground aria-selected:border-b-primary aria-selected:text-foreground",
        "chrome-icon": "text-muted-foreground hover:bg-accent hover:text-foreground aria-pressed:bg-accent aria-pressed:text-primary",
        cover: "border-on-image/20 bg-image-scrim/80 text-on-image hover:bg-image-scrim",
        close: "text-muted-foreground hover:bg-destructive/15 hover:text-destructive",

        default: "bg-primary-fill text-primary-fill-foreground hover:bg-primary-fill/90",
        outline:
          "border-input bg-control text-foreground hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground aria-pressed:border-primary/50 aria-pressed:bg-accent aria-pressed:text-primary-ink",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-[color-mix(in_oklch,var(--secondary),var(--foreground)_5%)] aria-expanded:bg-secondary aria-expanded:text-secondary-foreground",
        ghost:
          "text-muted-foreground hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground aria-pressed:bg-accent aria-pressed:text-primary-ink",
        destructive:
          "bg-destructive/10 text-destructive hover:bg-destructive/20 focus-visible:border-destructive/40 focus-visible:ring-destructive/20 dark:bg-destructive/20 dark:hover:bg-destructive/30 dark:focus-visible:ring-destructive/40",
        link: "text-link underline-offset-4 hover:underline",
        /** A selectable tile: a radio or checkbox drawn as a button, filled with the primary tint when checked. */
        choice:
          "justify-start gap-2.5 rounded-lg border-border-raised bg-control px-3 py-2 text-left font-normal whitespace-normal text-foreground hover:border-primary/45 hover:bg-accent aria-checked:border-primary aria-checked:bg-primary/10 aria-checked:hover:bg-primary/15",
      },
      size: {
        default:
          "h-8 gap-1.5 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
        xs: "h-6 gap-1 rounded-sm px-2 in-data-[slot=button-group]:rounded-md has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: "h-6.5 gap-1 rounded-sm px-2 in-data-[slot=button-group]:rounded-md has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-8 gap-1.5 px-3 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
        icon: "size-7",
        "icon-xs":
          "size-6 rounded-sm in-data-[slot=button-group]:rounded-md [&_svg:not([class*='size-'])]:size-3",
        "icon-sm":
          "size-6.5 rounded-sm in-data-[slot=button-group]:rounded-md",
        "icon-lg": "size-8",
        "icon-tall": "h-8.5 w-7 [&_svg:not([class*='size-'])]:size-4.5",
        /** The comfortable control height of a theme that states one (--sd-control-height); 2rem, the default
         * height, in any theme that does not. For the actions of a card or a form row. */
        control:
          "h-(--sd-control-height,2rem) gap-1.5 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2 [&_svg:not([class*='size-'])]:size-4",
        "icon-control": "size-(--sd-control-height,2rem) [&_svg:not([class*='size-'])]:size-4",
      },
    },
    compoundVariants: [
      {
        variant: "default",
        size: "control",
        className: "px-3.5 font-[620] has-data-[icon=inline-start]:pl-3",
      },
      {
        variant: "link",
        className: "h-auto px-0",
      },
      {
        // A choice tile grows with its label and description at every size, so the size's fixed height must not win.
        variant: "choice",
        className: "h-auto",
      },
    ],
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
  return (
    <ButtonPrimitive
      data-slot="button"
      data-variant={variant}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
