/** What opens over the page, each from its trigger; Command and a menu also inline. */
import { Copy, Settings, Trash2 } from "lucide-react"
import { useState } from "react"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import { Badge, type BadgeTone } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from "@/components/ui/command"
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuShortcut,
  ContextMenuTrigger,
} from "@/components/ui/context-menu"
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemTitle } from "@/components/ui/item"
import {
  OverlayPanel,
  OverlayPanelActions,
  OverlayPanelBody,
  OverlayPanelClose,
  OverlayPanelContent,
  OverlayPanelDescription,
  OverlayPanelFooter,
  OverlayPanelHeader,
  OverlayPanelTitle,
} from "@/components/ui/overlay-panel"
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet"
import { Textarea } from "@/components/ui/textarea"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { OverlayRegion, WindowScope } from "@/components/ui/window-scope"
import { Section, Specimen } from "./Specimen"

/** A review long enough to scroll on any screen: twelve changes, then a note. */
const CHANGES: { name: string; detail: string; tone: BadgeTone; kind: string }[] = [
  {
    name: "registry/sync-policy",
    detail: "Sync every node from the tagged registry, not main.",
    tone: "warning",
    kind: "~ modified",
  },
  {
    name: "fleet/canary-group",
    detail: "Two nodes take the change first and report health.",
    tone: "success",
    kind: "+ added",
  },
  {
    name: "fleet/rollout-window",
    detail: "Rollout waits for the quiet hours on each node.",
    tone: "warning",
    kind: "~ modified",
  },
  {
    name: "registry/legacy-mirror",
    detail: "The old mirror is no longer read by any node.",
    tone: "destructive",
    kind: "- removed",
  },
  {
    name: "checks/health-gate",
    detail: "A failed health check stops the rollout and rolls back.",
    tone: "success",
    kind: "+ added",
  },
  {
    name: "checks/drift-report",
    detail: "Nodes that drifted from the registry are listed first.",
    tone: "success",
    kind: "+ added",
  },
  {
    name: "fleet/retry-budget",
    detail: "Three retries per node before it is held for review.",
    tone: "warning",
    kind: "~ modified",
  },
  {
    name: "registry/pinned-items",
    detail: "Pinned items keep their version through the sync.",
    tone: "info",
    kind: "unchanged",
  },
  { name: "fleet/notify-owner", detail: "The owner is told when a node is held.", tone: "success", kind: "+ added" },
  {
    name: "checks/verify-after",
    detail: "Every node runs ui verify after it syncs.",
    tone: "success",
    kind: "+ added",
  },
  {
    name: "registry/stale-cache",
    detail: "Cached items older than the tag are dropped.",
    tone: "destructive",
    kind: "- removed",
  },
  {
    name: "fleet/rollback-plan",
    detail: "Rollback restores the previous tag on held nodes.",
    tone: "warning",
    kind: "~ modified",
  },
]

/** A long review: only its body scrolls, so the title and Back and Apply stay in view at any size. */
function ReviewDialog({ id, label }: { id: string; label: string }) {
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="outline" data-testid={`${id}-trigger`} />}>{label}</DialogTrigger>
      <DialogContent width="lg" data-testid={id}>
        <DialogHeader>
          <DialogTitle>Review the registry sync rollout before it is applied to every node in the fleet</DialogTitle>
          <DialogDescription>Twelve changes, in the order they land.</DialogDescription>
        </DialogHeader>
        <DialogBody>
          <ItemGroup>
            {CHANGES.map((change) => (
              <Item key={change.name} variant="outline" size="sm">
                <ItemContent>
                  <ItemTitle>
                    {change.name} <Badge tone={change.tone}>{change.kind}</Badge>
                  </ItemTitle>
                  <ItemDescription>{change.detail}</ItemDescription>
                </ItemContent>
                <ItemActions>
                  <Checkbox defaultChecked aria-label={`Include ${change.name}`} />
                </ItemActions>
              </Item>
            ))}
          </ItemGroup>
          <Field>
            <FieldLabel htmlFor={`${id}-note`}>Note for the agent</FieldLabel>
            <Textarea id={`${id}-note`} placeholder="Anything to hold back, or to watch on the canary nodes" />
            <FieldDescription>Sent with the decision.</FieldDescription>
          </Field>
        </DialogBody>
        <DialogFooter>
          <DialogClose render={<Button variant="outline">Back</Button>} />
          <DialogClose render={<Button>Apply</Button>} />
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** The same review, opened inside one window's body (window scope). */
function ReviewWindow() {
  const [container, setContainer] = useState<HTMLDivElement | null>(null)
  return (
    <div
      ref={setContainer}
      data-testid="review-window-owner"
      className="relative h-112 w-full overflow-hidden border p-3"
    >
      <WindowScope container={container}>
        <ReviewDialog id="review-window" label="Open review in this window" />
      </WindowScope>
    </div>
  )
}

function OverlayPanelDemo() {
  const [windowEl, setWindowEl] = useState<HTMLDivElement | null>(null)
  const [openA, setOpenA] = useState(true)
  const [openB, setOpenB] = useState(false)
  const [width, setWidth] = useState<"sm" | "md" | "lg">("md")
  const [side, setSide] = useState<"right" | "left">("right")
  const [docked, setDocked] = useState(false)
  const [draft, setDraft] = useState("")

  return (
    <div
      ref={setWindowEl}
      data-testid="overlay-panel-demo"
      className="relative flex h-96 w-full flex-col overflow-hidden rounded-lg border border-border bg-background"
    >
      <WindowScope container={windowEl}>
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border bg-card px-3 py-2">
          <span className="type-title text-foreground">Agent chat</span>
          <span className="type-label text-muted-foreground">View header stays clear of OverlayRegion</span>
          <div className="ml-auto flex flex-wrap items-center gap-1.5">
            {(["sm", "md", "lg"] as const).map((w) => (
              <Button
                key={w}
                size="xs"
                variant={width === w ? "secondary" : "ghost"}
                onClick={() => {
                  setWidth(w)
                  setOpenA(true)
                }}
              >
                {w}
              </Button>
            ))}
            <Button
              size="xs"
              variant="ghost"
              onClick={() => {
                setSide((s) => (s === "right" ? "left" : "right"))
                setOpenA(true)
              }}
            >
              Side: {side}
            </Button>
            <Button size="xs" variant="outline" onClick={() => setOpenA((v) => !v)}>
              {openA ? "Hide activity" : "Turn activity"}
            </Button>
            <Button size="xs" variant="outline" onClick={() => setOpenB(true)}>
              Agent open (no focus)
            </Button>
          </div>
        </div>
        <OverlayRegion className="flex flex-col gap-3 overflow-y-auto p-3.5">
          <p className="type-body text-foreground">
            Work stays interactive beneath a floating OverlayPanel. No scrim dims the window, and typing here is never
            interrupted when an agent opens a panel with takeFocus=false.
          </p>
          <div className="max-w-sm">
            <Input
              aria-label="Draft note behind overlay"
              placeholder="Keep typing while panel is open…"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
            />
          </div>
          {docked && (
            <p className="type-label text-muted-foreground">
              Dock requested: caller can promote this panel to a persistent Sidebar.
            </p>
          )}
          <OverlayPanel open={openA} onOpenChange={setOpenA} scope="window">
            <OverlayPanelContent
              width={width}
              side={side}
              onDock={() => {
                setDocked(true)
                setOpenA(false)
              }}
            >
              <OverlayPanelHeader>
                <OverlayPanelTitle>Turn activity · 6 steps</OverlayPanelTitle>
                <OverlayPanelDescription>Read-only trail · 14.2s · Escape closes</OverlayPanelDescription>
                <OverlayPanelActions>
                  <Badge tone="success" size="xs" dot>
                    Completed
                  </Badge>
                </OverlayPanelActions>
              </OverlayPanelHeader>
              <OverlayPanelBody>
                <ItemGroup density="dense">
                  {CHANGES.slice(0, 8).map((c) => (
                    <Item key={c.name} size="dense">
                      <ItemContent>
                        <ItemTitle>{c.name}</ItemTitle>
                        <ItemDescription>{c.detail}</ItemDescription>
                      </ItemContent>
                    </Item>
                  ))}
                </ItemGroup>
              </OverlayPanelBody>
              <OverlayPanelFooter>
                <span className="type-label text-muted-foreground">8 items</span>
                <OverlayPanelClose render={<Button size="xs" variant="outline" />}>Close</OverlayPanelClose>
              </OverlayPanelFooter>
            </OverlayPanelContent>
          </OverlayPanel>
          <OverlayPanel open={openB} onOpenChange={setOpenB} scope="window" takeFocus={false}>
            <OverlayPanelContent width="sm" side="right">
              <OverlayPanelHeader>
                <OverlayPanelTitle>Replaced panel (no focus steal)</OverlayPanelTitle>
                <OverlayPanelDescription>Opened with takeFocus=false; replaced prior panel.</OverlayPanelDescription>
              </OverlayPanelHeader>
              <OverlayPanelBody>
                <p className="type-body text-muted-foreground">
                  Opening this panel automatically replaced the first panel in the same window scope without moving
                  keyboard focus out of the draft input.
                </p>
              </OverlayPanelBody>
            </OverlayPanelContent>
          </OverlayPanel>
        </OverlayRegion>
      </WindowScope>
    </div>
  )
}

export function Overlays() {
  return (
    <>
      <Section
        title="Slice 3: OverlayPanel & OverlayRegion"
        about="Floating inset non-modal panel (sm/md/lg <= 50% container, raised edge + shadow, no scrim, Esc closes, replace-on-second, takeFocus=false for agent opens, bottom sheet below 480px)."
        draft="cw-20261202-0015"
      >
        <Specimen id="overlays/overlay-panel" label="OverlayPanel inside OverlayRegion" wide>
          <OverlayPanelDemo />
        </Specimen>
      </Section>
      <Section title="Over the page" about="Open each from its trigger. Command is shown inline as well.">
        <Specimen id="overlays/dialog" label="Dialog and AlertDialog">
          <Dialog>
            <DialogTrigger render={<Button variant="outline">Open dialog</Button>} />
            <DialogContent>
              <DialogHeader>
                <DialogTitle>A dialog</DialogTitle>
                <DialogDescription>Something to read or fill in before going on.</DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <DialogClose render={<Button variant="outline">Cancel</Button>} />
                <Button>Save</Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
          <AlertDialog>
            <AlertDialogTrigger render={<Button variant="destructive">Delete…</Button>} />
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Delete the draft?</AlertDialogTitle>
                <AlertDialogDescription>Its revisions go too. This cannot be undone.</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction>Delete</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </Specimen>
        <Specimen id="overlays/sheet-popover-tooltip" label="Sheet, Popover, Tooltip">
          <Sheet>
            <SheetTrigger render={<Button variant="outline">Open sheet</Button>} />
            <SheetContent>
              <SheetHeader>
                <SheetTitle>A sheet</SheetTitle>
                <SheetDescription>A panel from the edge of the screen.</SheetDescription>
              </SheetHeader>
              <SheetFooter>
                <Button>Done</Button>
              </SheetFooter>
            </SheetContent>
          </Sheet>
          <Popover>
            <PopoverTrigger render={<Button variant="outline">Open popover</Button>} />
            <PopoverContent>
              <PopoverHeader>
                <PopoverTitle>A popover</PopoverTitle>
                <PopoverDescription>A little more, next to what it is about.</PopoverDescription>
              </PopoverHeader>
            </PopoverContent>
          </Popover>
          <Tooltip>
            <TooltipTrigger render={<Button variant="ghost" size="icon" aria-label="Settings" />}>
              <Settings />
            </TooltipTrigger>
            <TooltipContent>Settings</TooltipContent>
          </Tooltip>
        </Specimen>
        <Specimen id="overlays/menus" label="DropdownMenu and ContextMenu">
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="outline">Open menu</Button>} />
            <DropdownMenuContent>
              <DropdownMenuGroup>
                <DropdownMenuLabel>Draft</DropdownMenuLabel>
                <DropdownMenuItem>
                  <Copy /> Duplicate <DropdownMenuShortcut>⌘D</DropdownMenuShortcut>
                </DropdownMenuItem>
                <DropdownMenuItem disabled>Archive</DropdownMenuItem>
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuLabel>View</DropdownMenuLabel>
                <DropdownMenuCheckboxItem defaultChecked>Show comments</DropdownMenuCheckboxItem>
                <DropdownMenuCheckboxItem>Show line numbers</DropdownMenuCheckboxItem>
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuRadioGroup defaultValue="all">
                <DropdownMenuRadioItem value="all">All changes</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="mine">Mine</DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive">
                <Trash2 /> Delete
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <ContextMenu>
            <ContextMenuTrigger className="grid h-16 w-48 place-items-center rounded-md border border-dashed border-border text-xs text-muted-foreground">
              Right-click here
            </ContextMenuTrigger>
            <ContextMenuContent>
              <ContextMenuItem>
                Copy <ContextMenuShortcut>⌘C</ContextMenuShortcut>
              </ContextMenuItem>
              <ContextMenuItem>Rename</ContextMenuItem>
            </ContextMenuContent>
          </ContextMenu>
        </Specimen>
        <Specimen id="overlays/command" label="Command (inline)">
          <Command className="w-full rounded-lg border border-border">
            <CommandInput placeholder="Run a command…" />
            <CommandList>
              <CommandEmpty>Nothing matches.</CommandEmpty>
              <CommandGroup heading="Desk">
                <CommandItem>
                  Open Notes <CommandShortcut>⌘N</CommandShortcut>
                </CommandItem>
                <CommandItem>Tile every window</CommandItem>
                <CommandItem>Show the agent</CommandItem>
              </CommandGroup>
            </CommandList>
          </Command>
        </Specimen>
        <Specimen
          id="overlays/dialog-body"
          label="Dialog with a scrolling body, over the desk and inside a window"
          wide
        >
          <div className="flex w-full flex-col gap-3">
            <div>
              <ReviewDialog id="review-desk" label="Open review" />
            </div>
            <ReviewWindow />
          </div>
        </Specimen>
      </Section>
    </>
  )
}
