import type { ComponentProps, ReactNode } from "react"
import { Search } from "lucide-react"
import { Button as BaseButton } from "@base-ui/react/button"
import { Button } from "@/components/ui/button"
import { Kbd } from "@/components/ui/kbd"
import { Sidebar } from "@/components/ui/sidebar"
import { cn } from "cn"

/** A publication's identity and actions, for the content slot of ShellHeader. */
export function EditorialBar({
  title,
  mark,
  onHome,
  leading,
  children,
}: {
  title: string
  mark: ReactNode
  onHome: () => void
  leading?: ReactNode
  children?: ReactNode
}) {
  return (
    <div
      data-slot="editorial-bar"
      className="flex h-14.25 w-full shrink-0 items-center gap-1.25 border-b border-border bg-card px-1.5 @[761px]:gap-3 @[761px]:px-5.25"
    >
      {leading}
      <BaseButton
        aria-label={title}
        onClick={onHome}
        className="inline-flex items-center rounded-md border border-transparent hover:bg-accent outline-none focus-visible:ring-2 focus-visible:ring-ring min-w-0 shrink gap-2 px-0 font-heading text-masthead font-[680] tracking-masthead text-foreground"
      >
        <span className="text-primary [&>svg]:size-6.5">{mark}</span>
        <span className="hidden truncate @[761px]:block">{title}</span>
      </BaseButton>
      <div className="flex-1" />
      {children}
    </div>
  )
}

/** Can be passed directly to a menu or popover trigger's render prop. */
export function EditorialAction({
  emphasis = "default",
  ...props
}: Omit<ComponentProps<typeof BaseButton>, "className"> & {
  emphasis?: "default" | "accent" | "filled"
}) {
  return (
    <BaseButton
      className={
        "text-listing " +
        cn(
          "inline-flex items-center justify-center w-7 border border-transparent rounded-md font-heading outline-none focus-visible:ring-2 focus-visible:ring-ring hover:bg-muted disabled:opacity-50 h-8.25 gap-2 leading-listing font-[510] tracking-normal text-foreground @[761px]:h-8.5 [&>svg]:size-4.5",
          emphasis !== "default" && "text-primary",
          emphasis === "filled" && "w-auto border-foreground/10 bg-accent px-3.5",
        )
      }
      {...props}
    />
  )
}

export function EditorialSidebar({
  label,
  search,
  shortcuts,
  footer,
  children,
}: {
  label: string
  search?: { label: string; shortcut?: string; onSelect: () => void }
  shortcuts?: ReactNode
  footer?: ReactNode
  children: ReactNode
}) {
  return (
    <Sidebar label={label} className="gap-0.5 overflow-y-auto p-3 [@media(min-height:951px)]:py-4.5">
      {search && (
        <Button
          variant="outline"
          size="control"
          title={search.label}
          aria-label={search.label}
          onClick={search.onSelect}
          className="mb-2 justify-start gap-2.5"
        >
          <Search className="size-4.5" />
          {search.label}
          {search.shortcut && (
            <Kbd className="ml-auto" size="xs">
              {search.shortcut}
            </Kbd>
          )}
        </Button>
      )}
      <div className="flex min-h-0 flex-col gap-0.75 overflow-y-auto overscroll-contain [@media(max-height:540px)]:shrink-0">
        {children}
      </div>
      {shortcuts && <div className="mx-0.75 mt-px mb-1.75 grid shrink-0 grid-cols-2 gap-2.25">{shortcuts}</div>}
      {footer && <div className="mt-auto flex shrink-0 items-center">{footer}</div>}
    </Sidebar>
  )
}
