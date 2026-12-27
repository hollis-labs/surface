import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"

/**
 * A reference: an icon and a short label. By default it is set inline in text like a word in the
 * sentence (`size="inline"`, the meta role). Standing alone in a row of references,
 * `size="label"` sets it at the label type role instead, so it follows the theme's type scale.
 * `appearance="reference"` is the linked source in a row of references (a card's attachments).
 * What it says and what happens on hover or click are the caller's (Surface's page core,
 * web/src/cite); the chip only draws the state it is given. Pass it as a hover card's trigger.
 */
const citeChipVariants = cva(
  "mx-px inline-flex w-fit max-w-full translate-y-[-0.5px] cursor-pointer items-center gap-1 rounded-sm border border-border bg-accent px-1 py-0 align-baseline font-mono font-normal whitespace-nowrap text-foreground transition-colors outline-none hover:border-primary focus-visible:border-primary [&>svg]:size-3 [&>svg]:shrink-0 [&>svg]:text-primary data-[kind=path]:bg-transparent data-[kind=path]:text-foreground/85 data-[kind=url]:border-transparent data-[kind=url]:bg-transparent data-[kind=url]:p-0 data-[kind=url]:font-sans data-[kind=url]:whitespace-normal data-[kind=url]:break-all data-[kind=url]:text-cite-link data-[kind=url]:underline data-[kind=url]:decoration-cite-link-line data-[kind=url]:underline-offset-2 data-[kind=url]:hover:decoration-current data-[kind=url]:focus-visible:decoration-current data-[kind=url]:[&>svg]:hidden",
  {
    variants: {
      state: {
        idle: "border-border bg-accent text-foreground hover:border-primary",
        loading: "border-border bg-accent/60 text-muted-foreground hover:border-primary",
        found: "border-border bg-accent text-foreground hover:border-primary",
        "not-found": "border-dashed border-border bg-transparent text-muted-foreground line-through decoration-muted-foreground/60 hover:border-muted-foreground",
        error: "border-destructive/40 bg-destructive/10 text-foreground hover:border-destructive",
        unsupported: "border-border bg-transparent text-foreground/85 hover:border-primary",
      },
      mono: {
        true: "font-mono",
        false: "font-mono",
      },
      size: {
        inline: "type-meta type-identifier",
        label: "text-(length:--type-label-size) leading-(--type-label-leading)",
      },
      /** `reference`: a linked source in a row of references (a card's attachments): the interface face at the
       * chrome role in the link colour, with the source's icon at full size. `chip` is the mono chip. */
      appearance: {
        chip: "",
        reference:
          "mx-0 min-h-7 translate-y-0 gap-1.5 rounded-md px-2 py-1 font-sans whitespace-normal wrap-anywhere [&>span]:overflow-visible [&>span]:text-clip [&>span]:whitespace-normal text-(length:--type-chrome-size) leading-(--type-chrome-leading) font-medium [&>svg]:size-4",
      },
    },
    compoundVariants: [
      {
        // A reference coloured by its kind family (data-cite-family, set from `family`): tinted, with a coloured
        // icon and label. The --cite-* values are unset in a palette without kind roles, so the chip keeps its
        // neutral look there.
        appearance: "chip",
        state: ["idle", "found"],
        className:
          "border-cite-edge bg-cite-tint text-cite-fg hover:border-cite-edge-strong hover:bg-cite-tint-strong focus-visible:border-cite-edge-strong focus-visible:bg-cite-tint-strong [&>svg]:text-cite-icon data-[kind=path]:bg-cite-path-tint data-[kind=path]:text-cite-path-fg",
      },
      {
        appearance: "reference",
        state: ["idle", "found"],
        className: "border-link/20 bg-link/10 text-link hover:border-link/45 [&>svg]:text-current",
      },
    ],
    defaultVariants: { state: "idle", mono: true, size: "inline", appearance: "chip" },
  }
)

type CiteChipState = NonNullable<VariantProps<typeof citeChipVariants>["state"]>

/** A reference's kind family: the palette's --kind-<family> colours the chip, when the palette states it. */
type CiteFamily = "ref" | "task" | "forge" | "file" | "knowledge" | "agent"

function CiteChip({
  className,
  state = "idle",
  mono = false,
  size = "inline",
  appearance = "chip",
  icon,
  label,
  family,
  ...props
}: Omit<React.ComponentProps<"button">, "children"> &
  VariantProps<typeof citeChipVariants> & {
    /** A lucide icon element, drawn small before the label. */
    icon?: React.ReactNode
    label: string
    /** The reference's kind family. Absent: the chip is neutral in every palette. */
    family?: CiteFamily
  }) {
  return (
    <button
      type="button"
      data-slot="cite-chip"
      data-cite-family={family}
      data-state={state}
      data-size={size}
      data-appearance={appearance === "chip" ? undefined : appearance}
      className={cn(citeChipVariants({ state, mono, size, appearance }), className)}
      {...props}
    >
      {icon}
      <span className="min-w-0 truncate">{label}</span>
    </button>
  )
}

export { CiteChip, citeChipVariants, type CiteChipState, type CiteFamily }
