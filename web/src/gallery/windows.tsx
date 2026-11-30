/** The app frame and window manager specimens. */
import { Bot, Columns2, FileText, Globe, LayoutGrid, MessagesSquare, Palette, Search, StickyNote } from "lucide-react"
import { useState } from "react"
import { AppFrame } from "@/components/ui/app-frame"
import { Button } from "@/components/ui/button"
import { type WindowInfo, WindowManager, type WindowTree } from "@/components/ui/window-manager"
import { Section, Specimen } from "./Specimen"

const START: WindowTree = {
  root: {
    type: "row",
    children: [
      { type: "stack", id: "left", weight: 60, wins: ["draft", "notes"], selected: 0 },
      { type: "stack", id: "right", weight: 40, wins: ["browser"] },
    ],
  },
  floats: [
    {
      id: "f",
      rect: { x: 40, y: 150, w: 220, h: 110 },
      root: { type: "row", children: [{ type: "stack", wins: ["scratch"] }] },
    },
  ],
}

const WINDOWS: WindowInfo[] = [
  { id: "draft", title: "Launch notes", icon: <FileText className="size-3.5" />, dirty: true },
  { id: "notes", title: "Notes", icon: <StickyNote className="size-3.5" /> },
  { id: "browser", title: "Example Domain", icon: <Globe className="size-3.5" /> },
  { id: "scratch", title: "Scratch", icon: <StickyNote className="size-3.5" /> },
]

export function Windows() {
  const [tree, setTree] = useState<WindowTree>(START)
  const [focus, setFocus] = useState<string | undefined>("draft")
  const [floating, setFloating] = useState(false)
  const [shown, setShown] = useState(true)
  const sampleBar = (
    <>
      <div className="flex items-center gap-1">
        <Button variant="ghost" size="xs" className="h-6 min-w-6 rounded-sm px-1.5 text-primary" aria-label="Menu">
          <LayoutGrid className="size-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="xs"
          className="h-6 min-w-6 rounded-sm px-1.5 text-muted-foreground"
          aria-label="Theme"
        >
          <Palette className="size-3.5" />
        </Button>
        <span className="px-2 text-foreground">Launch notes</span>
      </div>
      <div className="flex items-center gap-1">
        <Button
          variant="ghost"
          size="xs"
          className="h-6 min-w-6 rounded-sm px-1.5 text-muted-foreground"
          aria-label="Command palette"
        >
          <Search className="size-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="xs"
          className="h-6 min-w-6 rounded-sm px-1.5 text-muted-foreground"
          aria-label="Tiling"
        >
          <Columns2 className="size-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="xs"
          className="h-6 min-w-6 rounded-sm bg-accent px-1.5 text-primary"
          aria-label="Agent panel"
        >
          <Bot className="size-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="xs"
          className="h-6 min-w-6 rounded-sm px-1.5 text-muted-foreground"
          aria-label="Open Agent chat"
        >
          <MessagesSquare className="size-3.5" />
        </Button>
      </div>
    </>
  )
  return (
    <>
      <Section
        title="app-frame"
        about="The top bar, optional rail and side panel, and content area. The bar can dock in its own row or float over the top edge and slide out of sight."
      >
        <Specimen id="windows/app-frame-bar-modes" label="docked and floating bar modes" wide>
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-2 text-xs">
              <Button
                variant={floating ? "outline" : "secondary"}
                size="xs"
                onClick={() => {
                  setFloating(false)
                  setShown(true)
                }}
              >
                Docked (show)
              </Button>
              <Button
                variant={floating && shown ? "secondary" : "outline"}
                size="xs"
                onClick={() => {
                  setFloating(true)
                  setShown(true)
                }}
              >
                Floating (shown)
              </Button>
              <Button
                variant={floating && !shown ? "secondary" : "outline"}
                size="xs"
                onClick={() => {
                  setFloating(true)
                  setShown(false)
                }}
              >
                Floating (hidden / inert)
              </Button>
            </div>
            <div className="relative h-44 w-full overflow-hidden rounded-md border border-border">
              <AppFrame bar={sampleBar} barFloating={floating} barShown={shown}>
                <div className="flex size-full items-center justify-center bg-desk p-4 text-xs text-muted-foreground">
                  Workspace canvas ({floating ? (shown ? "floating bar visible" : "floating bar hidden") : "docked bar"}
                  )
                </div>
              </AppFrame>
            </div>
          </div>
        </Specimen>
      </Section>
      <Section
        draft="d_3f9690aa"
        title="window-manager"
        about="Drag a tab to move, split, tab or float a window. The tree is local to this window."
      >
        <Specimen id="windows/window-manager" label="two stacks and a float" wide>
          <div
            className="relative h-80 w-full overflow-hidden rounded-md border border-border bg-desk"
            style={{ "--window-gap": "6px" } as React.CSSProperties}
          >
            <WindowManager
              tree={tree}
              windows={WINDOWS}
              focus={focus}
              onArrange={(t, f) => {
                setTree(t)
                setFocus(f)
              }}
              onClose={() => {}}
            >
              {(id) => (
                <div className="p-3 text-xs text-muted-foreground">
                  The body of “{WINDOWS.find((w) => w.id === id)?.title}”.
                </div>
              )}
            </WindowManager>
          </div>
        </Specimen>
      </Section>
    </>
  )
}
