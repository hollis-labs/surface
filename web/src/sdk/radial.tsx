import { Compass } from "lucide-react"
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { Button } from "@/components/ui/button"
import { RadialMenu, type RadialMenuSlot } from "@/components/ui/radial-menu"
import { showObjectActionToast } from "../desk/ObjectActionsMenu"
import { Icon } from "./icon"
import {
  createObjectActionContext,
  formatObjectRef,
  getObjectActions,
  type ObjectActionContext,
  type ObjectRef,
  useObjectActions,
} from "./objectActions"
import {
  performRadialRun,
  type RadialCount,
  type RadialEffect,
  type RadialEvent,
  type RadialPlace,
  type RadialPlaceName,
  type RadialReceipt,
  type RadialState,
  radialClosed,
  radialGate,
  radialLayout,
  radialSlotAt,
  radialSlots,
  radialStep,
} from "./radial-model"

export type { RadialCount, RadialPlaceName, RadialReceipt } from "./radial-model"

export type RadialActionsProps = {
  /** The object whose registered actions the wheel offers. */
  obj: ObjectRef
  /** The trigger's visible label. Default: "Actions". */
  label?: string
  icon?: ReactNode
  /** Keep the descriptive label for assistive technology in dense action slots. */
  iconOnly?: boolean
  /** Four or eight places. Default: 4. */
  count?: RadialCount
  /** The action id for each place, clockwise from the top (`{ id, label }` names one that may be missing); `null` leaves a place empty. A place keeps its
   * position even when its action is withdrawn. Default: the first actions in the registry's order,
   * fixed when the wheel opens. */
  layout?: readonly (string | RadialPlaceName | null)[]
  /** Offer Surface's built-in object actions too. Default: only the ones modules and apps registered. */
  includeBuiltins?: boolean
  /** Replaces the context actions run with. Default: the one the object actions menu uses. */
  context?: ObjectActionContext
  /** One choice ran to the end. Once per choice, and only for a run that finished (not one the owner
   * declined, such as a Send they cancelled, and not one that failed); nothing is stored. */
  onReceipt?: (receipt: RadialReceipt) => void
  /** Closed without running anything (Escape, outside press, release away from every place), or a
   * choice the owner declined after it started. Never for a choice that is still running. */
  onCancel?: () => void
  disabled?: boolean
}

// The wheel's width: 22rem, or the viewport less a margin when that is narrower.
const WHEEL = 352
const MARGIN = 8
const MOVED = 6

/** Choose one of an object's registered actions on a wheel: press and drag the trigger onto a place,
 * or click it (or press Enter/Space on it) and choose. A release away from every place, Escape and
 * an outside press cancel. Focus returns to the trigger unless another control took focus.
 * Digits, arrows and Tab move among the
 * places; Escape or the hub steps back out of a submenu. The actions are the ones the ordinary menu
 * shows, looked up again when one runs, so a withdrawn or replaced action is refused. */
export function RadialActions({
  obj,
  label = "Actions",
  icon,
  iconOnly,
  count = 4,
  layout,
  includeBuiltins = false,
  context,
  onReceipt,
  onCancel,
  disabled,
}: RadialActionsProps) {
  const options = useMemo(() => ({ excludeBuiltins: !includeBuiltins }), [includeBuiltins])
  const actions = useObjectActions(obj, options)
  const [state, setState] = useState<RadialState>(radialClosed)
  const [origin, setOrigin] = useState<{ x: number; y: number }>()
  const current = useRef(state)
  const stroke = useRef<{ id: number; x: number; y: number; moved: boolean } | null>(null)
  const closing = useRef(false)
  const keyboard = useRef(false)
  const places = useRef<(RadialPlace | null)[]>([])
  const gate = useRef(radialGate())
  const face = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const ctx = useMemo(() => context ?? createObjectActionContext(showObjectActionToast), [context])
  // What the handlers below read: always the latest props, never the render a gesture began in.
  const latest = useRef({ obj, count, layout, options, onReceipt, onCancel, ctx })
  useLayoutEffect(() => {
    latest.current = { obj, count, layout, options, onReceipt, onCancel, ctx }
  })

  const slotsFor = useCallback((path: readonly string[], children?: readonly (RadialPlace | null)[]) => {
    const l = latest.current
    return radialSlots({
      actions: getObjectActions(l.obj, l.options),
      obj: l.obj,
      count: l.count,
      layout: places.current,
      path,
      children,
    })
  }, [])

  const performing = useRef<(effect: RadialEffect) => void>(() => {})
  const dispatch = useCallback(
    (event: RadialEvent) => {
      const l = latest.current
      if (event.type === "open") {
        // The places are fixed here, so they do not move while the wheel is open.
        places.current = radialLayout(getObjectActions(l.obj, l.options), l.count, l.layout)
        // Each opening has its own gate: a run left over from an earlier one cannot hold this one up.
        gate.current = radialGate()
      }
      const step = radialStep(current.current, event, { count: l.count, slotsFor })
      current.current = step.state
      setState(step.state)
      if (step.effect) performing.current(step.effect)
    },
    [slotsFor],
  )

  performing.current = (effect: RadialEffect) => {
    if (effect.type === "close") {
      stroke.current = null
      setOrigin(undefined)
      if (effect.cancelled) latest.current.onCancel?.()
      if (effect.focus === "trigger") requestAnimationFrame(() => trigger.current?.focus())
      return
    }
    if (effect.type === "late") {
      // A run ended after its wheel was closed. It has its own outcome and no wheel to draw it on.
      if (effect.outcome === "cancelled") latest.current.onCancel?.()
      else if (effect.outcome === "rejected" && effect.reason) latest.current.ctx.notify(effect.reason)
      return
    }
    void (async () => {
      const l = latest.current
      // The place as drawn now, for naming a refusal; the wheel is still the one that asked.
      const slot = slotsFor(effect.path, current.current.children)[effect.slot]
      // Looked up when it runs: a registration replaced or withdrawn since the wheel was drawn is not the one that runs.
      const done = await performRadialRun(effect, {
        actions: () => getObjectActions(l.obj, l.options),
        obj: l.obj,
        ctx: l.ctx,
        gate: gate.current,
        label: slot?.label,
        ref: formatObjectRef(l.obj),
      })
      if (!done) return
      if (done.receipt) l.onReceipt?.(done.receipt)
      // The end belongs to the opening that started the run (effect.epoch), not to the wheel now open.
      dispatch(done.event)
    })()
  }

  const open = state.open

  // Keys, while open. Enter and Space on a place are left to its own click, so one press is one choice.
  useEffect(() => {
    if (!open) return
    function key(e: KeyboardEvent) {
      if (e.defaultPrevented || e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return
      // A choice is running (a confirmation may be asking the owner): the keys are theirs, not the wheel's.
      if (current.current.busy) return
      const onPlace = (e.target as Element | null)?.closest?.("[data-radial-slot]")
      if ((e.key === "Enter" || e.key === " ") && onPlace) return
      if (!/^(Escape|Backspace|Enter| |Tab|Home|End|Arrow(Left|Right|Up|Down)|[1-9])$/.test(e.key)) return
      e.preventDefault()
      e.stopPropagation()
      if (e.repeat) return
      keyboard.current = true
      dispatch({ type: "key", key: e.key, shift: e.shiftKey })
    }
    function outside(e: Event) {
      const node = e.target as Node
      if (face.current?.contains(node) || trigger.current?.contains(node)) return
      const epoch = current.current.epoch
      dispatch({ type: "outside" })
      // Wait for the pointer's default focus action. A blank press needs a return
      // point, but a clicked control, another window or a new wheel owns its focus.
      requestAnimationFrame(() => {
        if (current.current.epoch !== epoch || current.current.open || !document.hasFocus()) return
        if (document.activeElement === document.body) trigger.current?.focus({ preventScroll: true })
      })
    }
    const blur = () => dispatch({ type: "outside" })
    document.addEventListener("keydown", key, true)
    document.addEventListener("pointerdown", outside, true)
    window.addEventListener("blur", blur)
    return () => {
      document.removeEventListener("keydown", key, true)
      document.removeEventListener("pointerdown", outside, true)
      window.removeEventListener("blur", blur)
    }
  }, [open, dispatch])

  // The keyboard's place is where focus is.
  useEffect(() => {
    if (!open || state.active === null || !keyboard.current) return
    face.current?.querySelector<HTMLElement>(`[data-radial-slot="${state.active}"]`)?.focus()
  }, [open, state.active])

  const placeAtPoint = (e: { clientX: number; clientY: number }) => {
    const box = face.current?.getBoundingClientRect()
    if (!box) return undefined
    return radialSlotAt(
      { dx: e.clientX - box.left - box.width / 2, dy: e.clientY - box.top - box.height / 2, size: box.width },
      latest.current.count,
    )
  }

  // Read on every render, with the registry: a replaced registration redraws while the wheel is open.
  const slots: RadialMenuSlot[] = radialSlots({
    actions,
    obj,
    count,
    layout: places.current,
    path: state.path,
    children: state.children,
  }).map((s) => ({
    slot: s.slot,
    label: s.label,
    icon: s.icon ? <Icon name={s.icon} /> : undefined,
    keyHint: s.id === undefined ? undefined : s.key,
    submenu: s.submenu,
    disabled: s.disabled,
    empty: s.id === undefined,
  }))
  const here = state.active === null ? undefined : slots[state.active]
  const level = state.path.length ? actions.find((a) => a.id === state.path[0])?.label : undefined
  const title = `${level ?? label}: ${obj.title ?? formatObjectRef(obj)}`

  const wheel = Math.min(WHEEL, (typeof innerWidth === "number" ? innerWidth : WHEEL) - 2 * MARGIN)
  const clamp = (v: number, size: number) => Math.min(size - wheel / 2 - MARGIN, Math.max(wheel / 2 + MARGIN, v))

  return (
    <>
      <Button
        ref={trigger}
        type="button"
        variant="ghost"
        size={iconOnly ? "icon-sm" : "sm"}
        className="touch-none"
        disabled={disabled}
        aria-label={iconOnly ? label : undefined}
        aria-haspopup="menu"
        aria-expanded={open}
        title={iconOnly ? label : "Press and drag onto an action, or click to choose"}
        onPointerDown={(e) => {
          if (e.button !== 0 || !e.isPrimary) return
          keyboard.current = false
          if (open) {
            closing.current = true
            return
          }
          const box = e.currentTarget.getBoundingClientRect()
          setOrigin({
            x: clamp(box.left + box.width / 2, innerWidth),
            y: clamp(box.top + box.height / 2, innerHeight),
          })
          stroke.current = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false }
          e.currentTarget.setPointerCapture(e.pointerId)
          dispatch({ type: "open", via: "pointer" })
        }}
        onPointerMove={(e) => {
          const g = stroke.current
          if (!g || g.id !== e.pointerId) return
          if (!g.moved && Math.hypot(e.clientX - g.x, e.clientY - g.y) < MOVED) return
          g.moved = true
          dispatch({ type: "point", at: placeAtPoint(e) })
        }}
        onPointerUp={(e) => {
          const g = stroke.current
          if (g && g.id === e.pointerId) {
            stroke.current = null
            // A drag ends in a choice, or in a cancel when it ends away from every place. A press that
            // did not move leaves the wheel open to choose from.
            if (g.moved) dispatch({ type: "release", at: placeAtPoint(e) })
          } else if (closing.current) dispatch({ type: "cancel" })
          closing.current = false
        }}
        onPointerCancel={() => {
          stroke.current = null
          if (current.current.open) dispatch({ type: "cancel" })
        }}
        onClick={(e) => {
          // A click with no pointer (Enter, Space, assistive technology) opens or closes it.
          if (e.detail !== 0) return
          if (open) dispatch({ type: "cancel" })
          else {
            keyboard.current = true
            const box = e.currentTarget.getBoundingClientRect()
            setOrigin({
              x: clamp(box.left + box.width / 2, innerWidth),
              y: clamp(box.top + box.height / 2, innerHeight),
            })
            dispatch({ type: "open", via: "keyboard" })
          }
        }}
      >
        {icon ?? <Compass />}
        {!iconOnly && label}
      </Button>
      {open &&
        origin &&
        createPortal(
          <div
            data-slot="radial-actions"
            className="fixed z-50 aspect-square -translate-1/2"
            style={{ left: origin.x, top: origin.y, width: wheel }}
          >
            <RadialMenu
              slots={slots}
              count={count}
              active={state.active}
              title={title}
              nested={state.path.length > 0}
              busy={state.busy}
              faceRef={face}
              status={state.notice ?? (here ? (here.disabled ?? here.label) : level)}
              onHubClick={(e) => dispatch({ type: "release", at: "hub", via: e.detail === 0 ? "keyboard" : "pointer" })}
              onSlotClick={(slot, e) => {
                keyboard.current = e.detail === 0
                dispatch({ type: "release", at: slot, via: e.detail === 0 ? "keyboard" : "pointer" })
              }}
              onPointerMove={(e) => {
                if (!stroke.current && e.pointerType !== "touch") dispatch({ type: "point", at: placeAtPoint(e) })
              }}
            />
          </div>,
          document.body,
        )}
    </>
  )
}
