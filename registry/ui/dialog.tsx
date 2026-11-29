import * as React from "react"
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog"
import { cn } from "cn"

import { Button } from "@/components/ui/button"
import { ScopedOverlayRoot, useOverlayBoundary } from "@/components/ui/window-scope"
import { XIcon } from "lucide-react"

function Dialog({ ...props }: DialogPrimitive.Root.Props & { scope?: "desk" | "window" }) {
  return <ScopedOverlayRoot {...props} />
}

function DialogTrigger({ ...props }: DialogPrimitive.Trigger.Props) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />
}

function DialogPortal({ ...props }: DialogPrimitive.Portal.Props) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />
}

function DialogClose({ ...props }: DialogPrimitive.Close.Props) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />
}

function DialogOverlay({
  className,
  ...props
}: DialogPrimitive.Backdrop.Props) {
  return (
    <DialogPrimitive.Backdrop
      data-slot="dialog-overlay"
      className={cn(
        "fixed inset-0 isolate z-50 bg-scrim duration-100 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0",
        className
      )}
      {...props}
    />
  )
}

function DialogContent({
  className,
  children,
  showCloseButton = true,
  scope,
  width = "md",
  ...props
}: DialogPrimitive.Popup.Props & {
  showCloseButton?: boolean
  scope?: "desk" | "window"
  width?: "sm" | "md" | "lg"
}) {
  const { container, modal, popup } = useOverlayBoundary(scope)
  return (
    <DialogPortal container={container ?? undefined}>
      {modal && <DialogPrimitive.Backdrop data-scope-scrim="" forceRender className="bg-scrim" style={{ position: container ? "absolute" : "fixed", inset: 0, zIndex: 50 }} />}
      <DialogPrimitive.Popup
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
        data-slot="dialog-content"
        data-scope={container ? "window" : "desk"}
        className={cn("z-50 shadow-surface-overlay flex flex-col gap-3.5 overflow-auto rounded-lg border border-border bg-card p-4 type-body text-card-foreground outline-none", className)}
        style={{ position: container ? "absolute" : "fixed", maxHeight: "calc(100% - 16px)", maxWidth: "calc(100% - 16px)", width: { sm: 320, md: 448, lg: 640 }[width], top: "50%", left: "50%", transform: "translate(-50%, -50%)", ...props.style }}
      >
        {children}
        {showCloseButton && (
          <DialogPrimitive.Close
            data-slot="dialog-close"
            render={
              <Button
                variant="ghost"
                className="absolute top-2 right-2"
                size="icon-sm"
              />
            }
          >
            <XIcon
            />
            <span className="sr-only">Close</span>
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Popup>
    </DialogPortal>
  )
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-header"
      className={cn("flex flex-col gap-2", className)}
      {...props}
    />
  )
}

function DialogFooter({
  className,
  showCloseButton = false,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  showCloseButton?: boolean
}) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        "-mx-4 -mb-4 flex flex-col-reverse gap-2 rounded-b-lg border-t bg-muted/50 p-4 sm:flex-row sm:justify-end",
        className
      )}
      {...props}
    >
      {children}
      {showCloseButton && (
        <DialogPrimitive.Close render={<Button variant="outline" />}>
          Close
        </DialogPrimitive.Close>
      )}
    </div>
  )
}

function DialogTitle({ className, ...props }: DialogPrimitive.Title.Props) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn(
        "type-title",
        className
      )}
      {...props}
    />
  )
}

function DialogDescription({
  className,
  ...props
}: DialogPrimitive.Description.Props) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn(
        "type-body text-muted-foreground *:[a]:underline *:[a]:underline-offset-3 *:[a]:hover:text-foreground",
        className
      )}
      {...props}
    />
  )
}

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
}
