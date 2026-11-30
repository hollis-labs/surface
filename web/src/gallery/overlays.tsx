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
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemTitle } from "@/components/ui/item"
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
import { WindowScope } from "@/components/ui/window-scope"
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

export function Overlays() {
  return (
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
            <DropdownMenuLabel>Draft</DropdownMenuLabel>
            <DropdownMenuItem>
              <Copy /> Duplicate <DropdownMenuShortcut>⌘D</DropdownMenuShortcut>
            </DropdownMenuItem>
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
      <Specimen id="overlays/dialog-body" label="Dialog with a scrolling body, over the desk and inside a window" wide>
        <div className="flex w-full flex-col gap-3">
          <div>
            <ReviewDialog id="review-desk" label="Open review" />
          </div>
          <ReviewWindow />
        </div>
      </Specimen>
    </Section>
  )
}
