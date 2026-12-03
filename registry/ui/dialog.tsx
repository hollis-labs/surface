import * as React from "react"
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog"
import { cn } from "cn"

import { Button } from "@/components/ui/button"
import { ScopedOverlayRoot, useOverlayBoundary } from "@/components/ui/window-scope"
import { XIcon } from "lucide-react"

/** What DialogContent shares with its slots: whether the close button is drawn, and the title and body it holds. */
type DialogLayout = {
  showCloseButton: boolean
  titleId?: string
  setTitleId: (id: string | undefined) => void
  title: React.RefObject<HTMLElement | null>
  body: React.RefObject<HTMLElement | null>
}
const DialogLayoutContext = React.createContext<DialogLayout | null>(null)

function useMergedRef<T extends HTMLElement>(...refs: (React.Ref<T> | React.RefObject<HTMLElement | null> | undefined)[]) {
  // The refs themselves are the dependencies.
  return React.useCallback((node: T | null) => {
    for (const ref of refs) {
      if (typeof ref === "function") ref(node)
      else if (ref) ref.current = node
    }
  }, refs)
}

function Dialog({ ...props }: DialogPrimitive.Root.Props & { scope?: "desk" | "window" }) {
  // A dialog opened from inside another starts without the outer one's layout.
  return <DialogLayoutContext.Provider value={null}><ScopedOverlayRoot {...props} /></DialogLayoutContext.Provider>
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
  width?: "sm" | "md" | "lg" | "workspace"
}) {
  const { container, modal, popup, finalFocus, popupRef } = useOverlayBoundary(scope, props.ref)
  const [titleId, setTitleId] = React.useState<string>()
  const title = React.useRef<HTMLElement | null>(null)
  const body = React.useRef<HTMLElement | null>(null)
  const layout = React.useMemo(() => ({ showCloseButton, titleId, setTitleId, title, body }), [showCloseButton, titleId])
  // With a DialogBody the dialog opens on its title, at the top, with nothing for Enter to activate.
  // Without one, Base UI's default: the first tabbable control, or the popup itself after a touch.
  const initialFocus: DialogPrimitive.Popup.Props["initialFocus"] = (type) =>
    body.current ? (title.current ?? true) : type === "touch" ? popupRef.current : true
  return (
    <DialogPortal container={container ?? undefined}>
      {modal && <DialogPrimitive.Backdrop data-scope-scrim="" forceRender className="bg-scrim" style={{ position: container ? "absolute" : "fixed", inset: 0, zIndex: 50 }} />}
      <DialogPrimitive.Popup
        {...props}
        ref={popup}
        initialFocus={props.initialFocus ?? initialFocus}
        finalFocus={props.finalFocus ?? finalFocus}
        onKeyDown={(event) => {
          props.onKeyDown?.(event)
          if (!container || !modal || event.key !== "Tab" || event.defaultPrevented) return
          const nodes = [...event.currentTarget.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), a[href], [tabindex="0"]')].filter(el => el.getClientRects().length > 0 && !el.closest("[inert]"))
          const next = event.shiftKey ? nodes.at(-1) : nodes[0]
          const active = document.activeElement
          const first = nodes[0], last = nodes.at(-1)
          // Focus on something that is not a Tab stop (the title, the popup) still wraps at the ends.
          const atStart = !!first && !!active && (active === first || !!(first.compareDocumentPosition(active) & Node.DOCUMENT_POSITION_PRECEDING))
          const atEnd = !!last && !!active && (active === last || (!last.contains(active) && !!(last.compareDocumentPosition(active) & Node.DOCUMENT_POSITION_FOLLOWING)))
          if (!nodes.length || (event.shiftKey ? atStart : atEnd)) {
            event.preventDefault()
            next?.focus()
          }
        }}
        data-slot="dialog-content"
        data-scope={container ? "window" : "desk"}
        className={cn("z-50 shadow-surface-overlay flex flex-col gap-3.5 overflow-auto has-[>[data-slot=dialog-body]]:overflow-clip rounded-lg border border-border-raised bg-popover p-4 type-body text-popover-foreground outline-none", className)}
        style={{ position: container ? "absolute" : "fixed", maxHeight: "calc(100% - 16px)", maxWidth: "calc(100% - 16px)", width: { sm: 320, md: 448, lg: 640, workspace: "92%" }[width], height: width === "workspace" ? "90%" : undefined, top: "50%", left: "50%", transform: "translate(-50%, -50%)", ...props.style }}
      >
        <DialogLayoutContext.Provider value={layout}>{children}</DialogLayoutContext.Provider>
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
  const layout = React.useContext(DialogLayoutContext)
  return (
    <div
      data-slot="dialog-header"
      className={cn("flex shrink-0 flex-col gap-2", layout?.showCloseButton && "pe-6", className)}
      {...props}
    />
  )
}

/**
 * The part of a dialog that scrolls. With it, the popup keeps its title and footer in view and only
 * this scrolls; when its content overflows it is a Tab stop, named by the title, so the keyboard can
 * scroll content that has no controls. Place it directly inside DialogContent, between the header
 * and the footer.
 */
function DialogBody({ className, ref, ...props }: React.ComponentProps<"div">) {
  const layout = React.useContext(DialogLayoutContext)
  const [element, setElement] = React.useState<HTMLDivElement | null>(null)
  const [overflows, setOverflows] = React.useState(false)
  const merged = useMergedRef<HTMLDivElement>(ref, setElement, layout?.body)
  React.useLayoutEffect(() => {
    if (!element) return
    const update = () => setOverflows(element.scrollHeight > element.clientHeight + 1)
    const resize = new ResizeObserver(update)
    const observe = () => {
      resize.disconnect()
      resize.observe(element)
      for (const child of element.children) resize.observe(child)
      update()
    }
    observe()
    const children = new MutationObserver(observe)
    children.observe(element, { childList: true })
    return () => {
      resize.disconnect()
      children.disconnect()
    }
  }, [element])
  return (
    <div
      data-slot="dialog-body"
      data-overflowing={overflows ? "" : undefined}
      tabIndex={overflows ? 0 : undefined}
      role={overflows ? "region" : undefined}
      aria-labelledby={overflows ? layout?.titleId : undefined}
      className={cn(
        "-mx-4 -my-1 flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto overscroll-contain px-4 py-1 outline-none focus-visible:inset-ring-2 focus-visible:inset-ring-ring/50",
        className
      )}
      {...props}
      ref={merged}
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
        "-mx-4 -mb-4 flex shrink-0 flex-col-reverse gap-2 rounded-b-lg border-t bg-muted/50 p-4 sm:flex-row sm:justify-end",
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

/** The dialog's name. It takes focus when the dialog opens on it, so it is never a Tab stop and draws no ring. */
function DialogTitle({ className, id, ref, ...props }: DialogPrimitive.Title.Props) {
  const layout = React.useContext(DialogLayoutContext)
  const generated = React.useId()
  const titleId = id ?? generated
  const merged = useMergedRef<HTMLHeadingElement>(ref, layout?.title)
  const setTitleId = layout?.setTitleId
  React.useLayoutEffect(() => {
    setTitleId?.(titleId)
    return () => setTitleId?.(undefined)
  }, [setTitleId, titleId])
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn(
        "type-title outline-none focus-visible:shadow-none",
        className
      )}
      {...props}
      id={titleId}
      ref={merged}
      tabIndex={-1}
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
  DialogBody,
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
