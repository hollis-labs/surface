import { GripVertical } from "lucide-react"
import {
  type PointerEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react"
import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import {
  isDrag,
  type NearbyOutcome,
  type NearbyTarget,
  type NearbyVia,
  resolveNearby,
  stepNearby,
} from "./nearby-model"

export type { NearbyOutcome, NearbyTarget, NearbyVia } from "./nearby-model"

/** A destination as drawn: the app may add its own icon. */
export type NearbyChoice = NearbyTarget & { readonly icon?: ReactNode }

export type NearbyChooserProps<T extends NearbyChoice> = {
  /** The trigger's visible label ("Route", "Send"). */
  label: string
  /** The trigger's icon. Default: a grip, since the trigger can be dragged. */
  icon?: ReactNode
  /** Keep the descriptive label for assistive technology in dense action slots. */
  iconOnly?: boolean
  /** Another element owns a native transfer. While dragging it, offer the same
   * destinations without changing the payload or intercepting drops elsewhere. */
  nativeDrag?: boolean
  /** The legal destinations now. Re-read at execution: a target that is gone or
   * disabled by then is rejected without calling `onChoose`. */
  targets: readonly T[]
  /** The owning app's command. Runs once per choice; return `{ rejected }` when
   * the app refuses (stale, not permitted). A promise keeps the trigger busy. */
  onChoose: (target: T, via: NearbyVia) => NearbyOutcome | Promise<NearbyOutcome>
  /** The target under the pointer or keyboard focus, `undefined` when none, so
   * the app can highlight the destination in its own view. */
  onHighlight?: (target: T | undefined) => void
  /** Closed without a choice (Escape, outside press, release off-target). */
  onCancel?: () => void
  /** Direct drop: map a drag point in the app's own view (a board token, a
   * list row) to one of `targets`' IDs. Consulted when the point is not over the
   * chooser's own destinations. The result is still resolved against the latest
   * `targets`, so an ID the app no longer offers is rejected. */
  locate?: (point: { x: number; y: number }, element: Element | null) => string | undefined
  /** Where the destinations open relative to the trigger. */
  side?: "top" | "bottom"
  /** Which trigger edge the destinations line up with. Default `end`: action slots sit at the end of a row. */
  align?: "start" | "center" | "end"
  /** Tiles offer larger targets for short drags and touch. */
  presentation?: "compact" | "tiles"
  /** When released in empty space, compact cancels and tiles stay available by default. */
  missBehavior?: "cancel" | "keep-open"
  disabled?: boolean
}

// Self-contained: react, lucide-react, the app's Button and Popover and ./nearby-model only,
// so an app can carry a copy of these two files before a Surface release ships them.

/** Pick a nearby destination for one contextual action: drag the trigger a short
 * way onto a target, or click it (or press Enter/Space) and choose. Arrow keys,
 * Home and End move between targets; Escape cancels and focus returns to the
 * trigger. Surface draws and picks; the app owns the targets and the command. */
export function NearbyChooser<T extends NearbyChoice>({
  label,
  icon,
  iconOnly,
  nativeDrag,
  targets,
  onChoose,
  onHighlight,
  onCancel,
  locate,
  side = "top",
  align = "end",
  presentation = "compact",
  missBehavior = presentation === "tiles" ? "keep-open" : "cancel",
  disabled,
}: NearbyChooserProps<T>) {
  const [open, setOpen] = useState(false)
  const [hover, setHover] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<string>()
  const start = useRef<{ x: number; y: number; id: number } | null>(null)
  const dragged = useRef(false)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const popup = useRef<HTMLDivElement>(null)
  const items = useRef(new Map<string, HTMLButtonElement>())
  const focusFirst = useRef(false)
  // Execution resolves against the latest props, not the render the gesture started in.
  const latest = useRef({ targets, onChoose, onHighlight, onCancel })
  useLayoutEffect(() => {
    latest.current = { targets, onChoose, onHighlight, onCancel }
  })
  const status = useId()

  const highlight = useCallback((id: string | undefined) => {
    setHover(id)
    latest.current.onHighlight?.(id === undefined ? undefined : latest.current.targets.find((t) => t.id === id))
  }, [])

  const close = useCallback(
    (cancelled: boolean, refocus: boolean) => {
      start.current = null
      setOpen(false)
      highlight(undefined)
      if (refocus) trigger.current?.focus()
      if (cancelled) latest.current.onCancel?.()
    },
    [highlight],
  )

  useEffect(() => {
    if (!open) return
    function key(event: KeyboardEvent) {
      if (event.key !== "Escape") return
      event.preventDefault()
      event.stopPropagation()
      close(true, true)
    }
    function outside(event: Event) {
      const node = event.target as Node
      if (!root.current?.contains(node) && !popup.current?.contains(node)) close(true, false)
    }
    document.addEventListener("keydown", key, true)
    document.addEventListener("pointerdown", outside, true)
    document.addEventListener("focusin", outside, true)
    return () => {
      document.removeEventListener("keydown", key, true)
      document.removeEventListener("pointerdown", outside, true)
      document.removeEventListener("focusin", outside, true)
    }
  }, [open, close])

  const wasDragging = useRef(nativeDrag)
  useEffect(() => {
    if (wasDragging.current && !nativeDrag) highlight(undefined)
    wasDragging.current = nativeDrag
  }, [nativeDrag, highlight])

  // Keyboard opens move focus to the first enabled target; a click or drag leaves it on the trigger.
  function initialFocus(): HTMLElement | false {
    if (!focusFirst.current) return false
    focusFirst.current = false
    const first = stepNearby(latest.current.targets, -1, "Home")
    return (first >= 0 && items.current.get(latest.current.targets[first].id)) || false
  }

  async function choose(id: string, via: NearbyVia) {
    close(false, true)
    const resolved = resolveNearby(latest.current.targets, id)
    if ("rejected" in resolved) {
      setNotice(resolved.rejected)
      return
    }
    setBusy(true)
    try {
      const outcome = await latest.current.onChoose(resolved.target, via)
      setNotice(outcome?.rejected)
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "That action failed.")
    } finally {
      setBusy(false)
    }
  }

  function hit(event: PointerEvent): string | undefined {
    const under = document.elementFromPoint(event.clientX, event.clientY)
    const el = under?.closest<HTMLElement>("[data-nearby-target]")
    if (el && popup.current?.contains(el)) return el.hasAttribute("disabled") ? undefined : el.dataset.nearbyTarget
    // Only the owning app knows what its own view's elements mean.
    const id = locate?.({ x: event.clientX, y: event.clientY }, under ?? null)
    return id !== undefined && latest.current.targets.some((t) => t.id === id && !t.disabled) ? id : undefined
  }

  function rove(event: React.KeyboardEvent, from: number) {
    const next = stepNearby(targets, from, event.key)
    if (next === from || next < 0) return
    event.preventDefault()
    items.current.get(targets[next].id)?.focus()
  }

  // The popover only places the destinations: in the themed portal, so a scrolling or
  // clipping ancestor cannot cut them off, flipped and shifted to stay in the viewport.
  // Opening, dismissal and focus stay with the chooser, so its own changes are ignored.
  const trayButton = (
    <Button
      ref={trigger}
      variant="ghost"
      size={iconOnly ? "icon-sm" : "sm"}
      aria-label={iconOnly ? label : undefined}
      className="touch-none"
      disabled={disabled}
      // Busy keeps focus on the trigger (a disabled button would drop it).
      aria-disabled={busy || undefined}
      aria-busy={busy || undefined}
      aria-describedby={notice ? status : undefined}
      title={iconOnly ? label : "Drag to a nearby destination, or click to choose"}
      onPointerDown={(e) => {
        if (busy || !e.isPrimary || e.button !== 0) return
        dragged.current = false
        start.current = { x: e.clientX, y: e.clientY, id: e.pointerId }
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={(e) => {
        const from = start.current
        if (!from || e.pointerId !== from.id) return
        if (!dragged.current && !isDrag(from, { x: e.clientX, y: e.clientY })) return
        if (!dragged.current) setNotice(undefined)
        dragged.current = true
        setOpen(true)
        const id = hit(e)
        if (id !== hover) highlight(id)
      }}
      onPointerCancel={() => close(true, false)}
      onPointerUp={(e) => {
        if (start.current?.id !== e.pointerId) return
        start.current = null
        if (!dragged.current) return
        const id = hit(e)
        if (id) void choose(id, "drag")
        else if (missBehavior === "cancel") close(true, true)
        else {
          highlight(undefined)
          setOpen(true)
        }
      }}
      onClick={(e) => {
        // The click that ends a drag is not a second gesture.
        if (busy || (e.detail && dragged.current)) return
        if (open && e.detail === 0 && missBehavior === "keep-open") {
          const first = stepNearby(targets, -1, "Home")
          if (first >= 0) items.current.get(targets[first].id)?.focus()
          return
        }
        if (open) {
          close(true, false)
          return
        }
        setNotice(undefined)
        focusFirst.current = e.detail === 0
        setOpen(true)
      }}
      onKeyDown={(e) => {
        if (!open && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
          e.preventDefault()
          focusFirst.current = true
          setOpen(true)
        }
      }}
    >
      {icon ?? <GripVertical />}
      {!iconOnly && label}
    </Button>
  )
  return (
    <div ref={root} className="inline-flex flex-col">
      <Popover open={open || !!nativeDrag} onOpenChange={() => {}}>
        <PopoverTrigger render={trayButton} />
        <PopoverContent
          ref={popup}
          flush
          side={side}
          align={align}
          sideOffset={presentation === "tiles" ? 9 : 4}
          data-nearby-presentation={presentation}
          initialFocus={initialFocus}
          finalFocus={false}
          className="w-max max-w-(--available-width)"
        >
          {presentation === "tiles" && (
            <div className="flex items-center justify-between gap-3 px-2 pb-2 type-meta">
              <span className="truncate">{label}</span>
              <span className="shrink-0">Drop or select</span>
            </div>
          )}
          <fieldset aria-label={`${label}: nearby destinations`} className="flex max-w-80 min-w-0 flex-wrap gap-1 p-2">
            {targets.map((target, i) => (
              <Button
                key={target.id}
                ref={(el) => {
                  if (el) items.current.set(target.id, el)
                  else items.current.delete(target.id)
                }}
                size="sm"
                variant={hover === target.id ? "default" : "outline"}
                data-nearby-target={target.id}
                data-highlighted={hover === target.id || undefined}
                disabled={!!target.disabled}
                title={target.disabled ?? target.hint}
                onDragOver={(e) => {
                  if (!nativeDrag || busy || disabled || target.disabled) return
                  e.preventDefault()
                  e.stopPropagation()
                  e.dataTransfer.dropEffect = "copy"
                  if (hover !== target.id) highlight(target.id)
                }}
                onDragLeave={() => {
                  if (nativeDrag) highlight(undefined)
                }}
                onDrop={(e) => {
                  if (!nativeDrag || busy || disabled || target.disabled) return
                  e.preventDefault()
                  e.stopPropagation()
                  void choose(target.id, "drag")
                }}
                onPointerEnter={() => highlight(target.id)}
                onPointerLeave={() => highlight(undefined)}
                onFocus={() => highlight(target.id)}
                onKeyDown={(e) => rove(e, i)}
                onClick={(e) => void choose(target.id, e.detail === 0 ? "keyboard" : "pointer")}
              >
                {presentation === "tiles" && target.icon ? <span>{target.icon}</span> : target.icon}
                {target.label}
              </Button>
            ))}
            {!targets.length && <p className="px-1 type-meta text-muted-foreground">No destinations nearby.</p>}
          </fieldset>
        </PopoverContent>
      </Popover>
      {notice && (
        <p id={status} role="status" className="type-meta text-muted-foreground">
          {notice}
        </p>
      )}
    </div>
  )
}
