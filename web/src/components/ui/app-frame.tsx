import * as React from "react"
import { cn } from "cn"
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable"

/**
 * An app's frame: a bar across the top, a rail down the left, a side panel on the right,
 * and the content in the middle. Each region is optional. The bar shows when it is given;
 * the rail and the side panel are sidebars and stay hidden until the app opens them
 * (`showRail`, `showSide`), so a new app starts with the content alone and a button to open
 * what it needs. The side panel can be dragged wider or narrower. Layout
 * only: what goes in each region is the app's.
 *
 * The bar is docked by default: it takes its own row. With `barFloating` it lies over the top of
 * the content instead, so the content has the whole height, and `barShown` slides it in and out.
 * Showing or hiding a floating bar moves nothing under it. A hidden bar is inert: it cannot take
 * the keyboard focus while it cannot be seen.
 */
function AppFrame({
  bar,
  rail,
  side,
  showBar = true,
  barFloating = false,
  barShown = true,
  showRail = false,
  showSide = false,
  sideSize = 420,
  sideMinSize = 280,
  sideMaxSize = "60%",
  onSideResize,
  children,
  className,
  ...props
}: Omit<React.ComponentProps<"div">, "children"> & {
  bar?: React.ReactNode
  rail?: React.ReactNode
  side?: React.ReactNode
  showBar?: boolean
  /** The bar lies over the content's top edge instead of taking a row of its own. */
  barFloating?: boolean
  /** For a floating bar: slid in (true) or out of sight (false). */
  barShown?: boolean
  showRail?: boolean
  showSide?: boolean
  /** The side panel's width when it opens, in pixels. */
  sideSize?: number
  sideMinSize?: number | string
  sideMaxSize?: number | string
  /** The side panel's width, in pixels, as the person drags it. */
  onSideResize?: (px: number) => void
  children?: React.ReactNode
}) {
  const withSide = showSide && side !== undefined && side !== null
  return (
    <div data-slot="app-frame" className={cn("relative flex h-full min-h-0 flex-col bg-desk text-foreground", className)} {...props}>
      {showBar && bar !== undefined && bar !== null && (
        <header
          data-slot="app-frame-bar"
          data-floating={barFloating || undefined}
          data-shown={barFloating ? barShown : undefined}
          inert={barFloating && !barShown}
          className={cn(
            "flex h-desk-bar shrink-0 items-center justify-between gap-2 bg-desk px-2 py-0 type-chrome text-muted-foreground select-none",
            !barFloating && "mb-1",
            barFloating &&
              "absolute inset-x-0 top-0 z-40 bg-desk shadow-surface-popover transition-transform duration-150 ease-out data-[shown=false]:-translate-y-full data-[shown=false]:shadow-none motion-reduce:transition-none",
          )}
        >
          {bar}
        </header>
      )}
      <div className="flex min-h-0 flex-1">
        {showRail && rail !== undefined && rail !== null && (
          <nav data-slot="app-frame-rail" className="flex w-12 shrink-0 flex-col items-center gap-1 border-r border-border py-2">
            {rail}
          </nav>
        )}
        <ResizablePanelGroup orientation="horizontal" className="min-w-0 flex-1">
          <ResizablePanel id="content" minSize={240}>
            <main data-slot="app-frame-content" className="relative size-full min-h-0 min-w-0 overflow-hidden">
              {children}
            </main>
          </ResizablePanel>
          {withSide && (
            <>
              <ResizableHandle />
              <ResizablePanel
                id="side"
                defaultSize={sideSize}
                minSize={sideMinSize}
                maxSize={sideMaxSize}
                groupResizeBehavior="preserve-pixel-size"
                onResize={(size) => onSideResize?.(Math.round(size.inPixels))}
              >
                <aside data-slot="app-frame-side" className="flex size-full min-h-0 flex-col overflow-hidden bg-background">
                  {side}
                </aside>
              </ResizablePanel>
            </>
          )}
        </ResizablePanelGroup>
      </div>
    </div>
  )
}

export { AppFrame }
