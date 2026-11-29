import * as React from "react"
import { Dialog as SheetPrimitive } from "@base-ui/react/dialog"
import { cn } from "cn"

import { Button } from "@/components/ui/button"
import { ScopedOverlayRoot, useOverlayBoundary } from "@/components/ui/window-scope"
import { XIcon } from "lucide-react"

function Sheet({ ...props }: SheetPrimitive.Root.Props & { scope?: "desk" | "window" }) {
  return <ScopedOverlayRoot {...props} />
}

function SheetTrigger({ ...props }: SheetPrimitive.Trigger.Props) {
  return <SheetPrimitive.Trigger data-slot="sheet-trigger" {...props} />
}

function SheetClose({ ...props }: SheetPrimitive.Close.Props) {
  return <SheetPrimitive.Close data-slot="sheet-close" {...props} />
}

function SheetPortal({ ...props }: SheetPrimitive.Portal.Props) {
  return <SheetPrimitive.Portal data-slot="sheet-portal" {...props} />
}

function SheetOverlay({ className, ...props }: SheetPrimitive.Backdrop.Props) {
  return (
    <SheetPrimitive.Backdrop
      data-slot="sheet-overlay"
      className={cn(
        "fixed inset-0 z-50 bg-scrim transition-opacity duration-150 data-ending-style:opacity-0 data-starting-style:opacity-0",
        className
      )}
      {...props}
    />
  )
}

function SheetContent({
  className,
  children,
  side = "right",
  showCloseButton = true,
  scope,
  width = "md",
  responsiveSide,
  ...props
}: SheetPrimitive.Popup.Props & {
  side?: "top" | "right" | "bottom" | "left"
  showCloseButton?: boolean
  scope?: "desk" | "window"
  width?: "sm" | "md" | "lg"
  responsiveSide?: "right-to-bottom"
}) {
  const { container, modal, popup } = useOverlayBoundary(scope)
  const [narrow, setNarrow] = React.useState(false)
  React.useLayoutEffect(() => {
    const measure = () => setNarrow((container?.clientWidth ?? window.innerWidth) < 480)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(container ?? document.documentElement)
    return () => observer.disconnect()
  }, [container])
  const effectiveSide = responsiveSide === "right-to-bottom" && narrow ? "bottom" : side
  return (
    <SheetPortal container={container ?? undefined}>
      {modal && <SheetPrimitive.Backdrop data-scope-scrim="" forceRender className="bg-scrim" style={{ position: container ? "absolute" : "fixed", inset: 0, zIndex: 50 }} />}
      <SheetPrimitive.Popup
        {...props}
        ref={popup}
        finalFocus={props.finalFocus ?? (() => container && !container.contains(document.activeElement) ? false : true)}
        onKeyDown={(event) => {
          props.onKeyDown?.(event)
          if (!container || !modal || event.key !== "Tab" || event.defaultPrevented) return
          const nodes = [...event.currentTarget.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), a[href], [tabindex="0"]')].filter(el => el.getClientRects().length > 0 && !el.closest("[inert]"))
          const next = event.shiftKey ? nodes.at(-1) : nodes[0]
          if (!nodes.length || document.activeElement === (event.shiftKey ? nodes[0] : nodes.at(-1))) {
            event.preventDefault()
            next?.focus()
          }
        }}
        data-slot="sheet-content"
        data-scope={container ? "window" : "desk"}
        data-side={effectiveSide}
        className={cn("z-50 shadow-surface-overlay flex flex-col gap-4 overflow-auto border border-border bg-popover type-body text-popover-foreground outline-none", className)}
        style={{ position: container ? "absolute" : "fixed", maxHeight: "calc(100% - 16px)", maxWidth: "calc(100% - 16px)", width: { sm: 320, md: 448, lg: 640 }[width], ...(effectiveSide === "right" ? { right: 0, top: 0, bottom: 0 } : effectiveSide === "left" ? { left: 0, top: 0, bottom: 0 } : effectiveSide === "top" ? { left: 0, right: 0, top: 0, width: "100%" } : { left: 0, right: 0, bottom: 0, width: "100%" }), ...props.style }}
      >
        {children}
        {showCloseButton && (
          <SheetPrimitive.Close
            data-slot="sheet-close"
            render={
              <Button
                variant="ghost"
                className="absolute top-3 right-3"
                size="icon-sm"
              />
            }
          >
            <XIcon
            />
            <span className="sr-only">Close</span>
          </SheetPrimitive.Close>
        )}
      </SheetPrimitive.Popup>
    </SheetPortal>
  )
}

function SheetHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sheet-header"
      className={cn("flex flex-col gap-0.5 p-4", className)}
      {...props}
    />
  )
}

function SheetFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="sheet-footer"
      className={cn("mt-auto flex flex-col gap-2 p-4", className)}
      {...props}
    />
  )
}

function SheetTitle({ className, ...props }: SheetPrimitive.Title.Props) {
  return (
    <SheetPrimitive.Title
      data-slot="sheet-title"
      className={cn(
        "type-title text-foreground",
        className
      )}
      {...props}
    />
  )
}

function SheetDescription({
  className,
  ...props
}: SheetPrimitive.Description.Props) {
  return (
    <SheetPrimitive.Description
      data-slot="sheet-description"
      className={cn("type-body text-muted-foreground", className)}
      {...props}
    />
  )
}

export {
  Sheet,
  SheetTrigger,
  SheetClose,
  SheetContent,
  SheetHeader,
  SheetFooter,
  SheetTitle,
  SheetDescription,
}
