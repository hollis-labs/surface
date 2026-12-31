import { stepNearby } from "./nearby-model.ts"

/**
 * The rules of the radial presentation of Object Actions: where each choice sits, what a point,
 * a key or a release means, and how a choice runs. No React and no SDK imports, so the rules are
 * tested on their own (web/src/radial.test.ts) and the drawing in ./radial.tsx only follows them.
 *
 * The radial is a second way to pick among actions that `registerObjectAction` already registered:
 * it adds no action store, no ranking and no command of its own. The same action id runs from the
 * ordinary menu, a nearby chooser and the wheel, and is looked up again at the moment it runs.
 *
 * Behaviour follows the owner-approved Basalisk wheel: places are fixed clockwise from the top and
 * never move; a letter, digit or arrow reaches the same place every time; a submenu has Back in the
 * middle; a release away from every place cancels; Escape steps back before it closes.
 */

/** A wheel has four or eight places. */
export type RadialCount = 4 | 8
export type RadialVia = "pointer" | "keyboard"

/** One place on the wheel as the app laid it out: kept so a withdrawn action can still be named. */
export interface RadialPlace {
  readonly id: string
  /** Who a destination is, where its id alone is not enough (see `ObjectActionDef.children`). */
  readonly identity?: string
  readonly alias?: string
  readonly label: string
  readonly icon?: string
  readonly submenu: boolean
}

/** How an app may name a place in its layout, so one that is missing still has a label: `{ id, label }`. */
export interface RadialPlaceName {
  readonly id: string
  readonly label?: string
  readonly icon?: string
}

/** One place as drawn and chosen. `slot` is clockwise from the top and never changes. */
export interface RadialSlot {
  readonly slot: number
  /** Action id (top level) or child id (inside a submenu); absent for an empty place. */
  readonly id?: string
  /** A submenu destination's identity and alias, when it has them (kept with the place, so a run finds the same destination). */
  readonly identity?: string
  readonly alias?: string
  readonly label: string
  readonly icon?: string
  /** Choosing it opens the destinations of the action. */
  readonly submenu: boolean
  /** Present: shown, not choosable, with this reason. An empty place is always disabled. */
  readonly disabled?: string
  /** The key that reaches it: "1".."8". */
  readonly key: string
}

/**
 * What an action's `run` may answer. Object Actions owns this contract (ObjectActionResult in
 * ./objectActions.ts); this is its shape, so the model needs no SDK import. Nothing, or `done`, is
 * a finished run; `cancelled` (an owner declined) and `failed` are not, and leave no receipt.
 */
// biome-ignore lint/suspicious/noConfusingVoidType: a `run` that returns nothing is the common case and must stay assignable
export type RadialRunResult = void | { readonly status: "done" | "cancelled" | "failed"; readonly reason?: string }

/** The shape of an Object Action this model reads. `ObjectActionDef` satisfies it. */
export interface RadialActionLike<O = never, C = never> {
  readonly id: string
  readonly label: string
  readonly icon?: string
  /** True when the provider behind a destination's `identity` was withdrawn (so its `alias` may be used). */
  readonly destinationWithdrawn?: (identity: string) => boolean
  readonly children?: readonly {
    readonly id: string
    readonly identity?: string
    readonly alias?: string
    readonly label: string
    readonly icon?: string
    readonly when?: (obj: O) => boolean
    readonly run: (obj: O, ctx: C) => RadialRunResult | Promise<RadialRunResult>
  }[]
  readonly run?: (obj: O, ctx: C) => RadialRunResult | Promise<RadialRunResult>
}

export type RadialObject = { readonly kind: string; readonly id: string }

/** Where place `slot` of `count` sits, as percentages of the wheel's box: clockwise from the top. */
export function radialPlace(slot: number, count: RadialCount): { left: number; top: number } {
  const angle = (slot * 2 * Math.PI) / count
  const radius = count > 4 ? 34 : 32
  return { left: 50 + radius * Math.sin(angle), top: 50 - radius * Math.cos(angle) }
}

/**
 * The places as laid out now, kept so a withdrawn action can still be named. `ids` fixes which action
 * sits where (an id, or `{ id, label }` to name it if it is missing; `null` leaves a place empty);
 * without it the first `count` actions in the registry's order are used, then empty places.
 * A submenu shows its first `count` destinations.
 */
export function radialLayout<O, C>(
  actions: readonly RadialActionLike<O, C>[],
  count: RadialCount,
  ids?: readonly (string | RadialPlaceName | null)[],
): (RadialPlace | null)[] {
  return Array.from({ length: count }, (_, i) => {
    const want = ids ? ids[i] : undefined
    const name = typeof want === "string" ? { id: want } : (want ?? undefined)
    const a = ids ? (name ? actions.find((x) => x.id === name.id) : undefined) : actions[i]
    if (a) return { id: a.id, label: a.label, icon: a.icon, submenu: Boolean(a.children?.length) }
    // Not registered when the wheel opened: the place is still there, named as the app named it.
    return name ? { id: name.id, label: name.label ?? name.id, icon: name.icon, submenu: false } : null
  })
}

const EMPTY = "Nothing here."

/**
 * The destination a place or a choice means, among an action's own now. A destination with an
 * identity (its provider and its id together) is that one exactly. Only if it is no longer offered
 * AND the action says its provider was withdrawn (not merely ineligible) does its alias find it
 * again (a provider registered anew). One without an identity is found by id. Never by position.
 */
function findDestination<T extends { id: string; identity?: string; alias?: string }>(
  parent: { readonly children?: readonly T[]; readonly destinationWithdrawn?: (identity: string) => boolean },
  want: { id: string; identity?: string; alias?: string },
): T | undefined {
  const children = parent.children
  if (want.identity === undefined) return children?.find((c) => c.id === want.id)
  const exact = children?.find((c) => c.identity === want.identity)
  if (exact || want.alias === undefined || !parent.destinationWithdrawn?.(want.identity)) return exact
  return children?.find((c) => c.alias === want.alias)
}

function empty(slot: number): RadialSlot {
  return { slot, label: "", submenu: false, disabled: EMPTY, key: String(slot + 1) }
}

function applies<O>(when: ((obj: O) => boolean) | undefined, obj: O): boolean {
  try {
    return when ? when(obj) : true
  } catch {
    return false
  }
}

/**
 * The places for one level. `layout` fixes which action sits where (an id, or the place as laid out
 * before); without one the first actions in order are used. An action that has gone, or a destination
 * that no longer applies, keeps its place and is disabled with a reason: nothing else moves into it.
 * `path` is the open action's id for its destinations, or empty for the top level. `children` is the
 * destinations as they were when the submenu opened (`radialStep` keeps them): a place is then the
 * destination it showed, found again by id, and a withdrawn one stays in its place, disabled. Without
 * it, the destinations are the action's own, in its order.
 */
export function radialSlots<O extends RadialObject, C>(input: {
  actions: readonly RadialActionLike<O, C>[]
  obj: O
  count: RadialCount
  layout?: readonly (string | RadialPlace | null | undefined)[]
  path?: readonly string[]
  children?: readonly (RadialPlace | null)[]
}): RadialSlot[] {
  const { actions, obj, count, path = [] } = input
  if (path.length) {
    const parent = actions.find((a) => a.id === path[0])
    return Array.from({ length: count }, (_, i) => {
      if (!parent) return { ...empty(i), disabled: "This action is no longer available." }
      const frozen = input.children ? (input.children[i] ?? null) : undefined
      if (frozen === null) return empty(i)
      // A frozen place is the destination it showed, never the one at its position.
      const child = frozen ? findDestination(parent, frozen) : parent.children?.[i]
      if (frozen && !child) {
        return {
          slot: i,
          id: frozen.id,
          identity: frozen.identity,
          alias: frozen.alias,
          label: frozen.label,
          icon: frozen.icon,
          submenu: false,
          disabled: `${frozen.label} is no longer available.`,
          key: String(i + 1),
        }
      }
      if (!child) return empty(i)
      const ok = applies(child.when, obj)
      return {
        slot: i,
        id: child.id,
        identity: child.identity,
        alias: child.alias,
        label: child.label,
        icon: child.icon,
        submenu: false,
        disabled: ok ? undefined : `${child.label} is not available for this object.`,
        key: String(i + 1),
      }
    })
  }
  const layout = input.layout ?? radialLayout(actions, count)
  return Array.from({ length: count }, (_, i) => {
    const place = layout[i]
    if (!place) return empty(i)
    const ref: Partial<RadialPlace> & { id: string } = typeof place === "string" ? { id: place } : place
    const live = actions.find((a) => a.id === ref.id)
    if (!live) {
      const label = ref.label ?? ref.id
      return {
        slot: i,
        id: ref.id,
        label,
        icon: ref.icon,
        submenu: Boolean(ref.submenu),
        disabled: `${label} is no longer available.`,
        key: String(i + 1),
      }
    }
    const submenu = Boolean(live.children?.length)
    return {
      slot: i,
      id: live.id,
      label: live.label,
      icon: live.icon,
      submenu,
      disabled: submenu || live.run ? undefined : `${live.label} has nothing to run.`,
      key: String(i + 1),
    }
  })
}

/** Share of the wheel's width: the hub, the rim, and how far from a place's axis still counts as it. */
const HUB = 0.145
const RIM = 0.52
const REACH = 0.46

/**
 * What lies under a point `dx`,`dy` from the wheel's centre, on a wheel `size` wide: a place's number,
 * "hub", or undefined (between places, or off the rim). The same geometry for mouse, pen and touch.
 */
export function radialSlotAt(
  point: { dx: number; dy: number; size: number },
  count: RadialCount,
): number | "hub" | undefined {
  const far = Math.hypot(point.dx, point.dy) / point.size
  if (far < HUB) return "hub"
  const turn = (Math.atan2(point.dx, -point.dy) * count) / (2 * Math.PI)
  if (far > RIM || Math.abs(turn - Math.round(turn)) > REACH) return undefined
  return (Math.round(turn) + count) % count
}

export interface RadialState {
  readonly open: boolean
  /** The open action's id while its destinations show; empty at the top level. */
  readonly path: readonly string[]
  /** The current place (highlighted, and the one Enter takes), or null. */
  readonly active: number | null
  /** The destinations of the open action as they stood when its submenu opened, place by place. */
  readonly children?: readonly (RadialPlace | null)[]
  /** A choice is running: nothing else is accepted until it settles. */
  readonly busy: boolean
  /** Why the last choice was refused. */
  readonly notice?: string
  /**
   * Which opening of the wheel this is, counted up each time it opens and kept when it closes. A run
   * belongs to the opening that started it, so one that settles after the wheel was closed (and maybe
   * opened again) cannot close, unbusy or refocus a wheel it did not start.
   */
  readonly epoch: number
}

export const radialClosed = (epoch = 0): RadialState => ({ open: false, path: [], active: null, busy: false, epoch })

export type RadialEvent =
  | { type: "open"; via: RadialVia }
  | { type: "point"; at: number | "hub" | undefined }
  /** `via` is "keyboard" for a click that came from a key or assistive technology (no pointer). */
  | { type: "release"; at: number | "hub" | undefined; via?: RadialVia }
  | { type: "key"; key: string; shift?: boolean }
  | { type: "outside" }
  | { type: "cancel" }
  /** A choice ended. `epoch` is the opening that started it (the `run` effect carried it). */
  | { type: "settled"; epoch: number; outcome: RadialSettled; reason?: string }

/** How a run ended: it finished, its owner declined it, or it was refused or failed. */
export type RadialSettled = "done" | "cancelled" | "rejected"

export type RadialEffect =
  | {
      type: "run"
      id: string
      identity?: string
      alias?: string
      path: readonly string[]
      slot: number
      via: RadialVia
      epoch: number
    }
  | { type: "close"; cancelled: boolean; focus: "trigger" | null }
  /** A run ended after its wheel was closed: its own outcome, with no wheel to draw it on. */
  | { type: "late"; outcome: RadialSettled; reason?: string }

export interface RadialEnv {
  readonly count: RadialCount
  /** The places for a level, read now. `children` is the open submenu's places as they were frozen. */
  readonly slotsFor: (path: readonly string[], children?: readonly (RadialPlace | null)[]) => readonly RadialSlot[]
}

export interface RadialStep {
  readonly state: RadialState
  readonly effect?: RadialEffect
}

const targets = (slots: readonly RadialSlot[]) =>
  slots.map((s) => ({ id: String(s.slot), label: s.label, disabled: s.disabled }))
const firstEnabled = (slots: readonly RadialSlot[]): number | null => {
  const i = stepNearby(targets(slots), -1, "Home")
  return i < 0 ? null : i
}
const close = (state: RadialState, cancelled: boolean, focus: "trigger" | null): RadialStep => ({
  state: radialClosed(state.epoch),
  // A choice that is still running is not cancelled by closing the wheel: it reports its own end.
  effect: { type: "close", cancelled: cancelled && !state.busy, focus },
})
const place = (s: RadialSlot): RadialPlace | null =>
  s.id === undefined
    ? null
    : { id: s.id, identity: s.identity, alias: s.alias, label: s.label, icon: s.icon, submenu: s.submenu }

/** One step of the wheel: the next state and, when something must happen outside it, the effect. */
export function radialStep(state: RadialState, event: RadialEvent, env: RadialEnv): RadialStep {
  if (event.type === "open") {
    const active = event.via === "keyboard" ? firstEnabled(env.slotsFor([])) : null
    return { state: { open: true, path: [], active, busy: false, epoch: state.epoch + 1 } }
  }
  if (event.type === "settled") {
    // Only the opening that started a run is changed by it; any other hears of it as a late outcome.
    if (!state.open || event.epoch !== state.epoch) {
      return { state, effect: { type: "late", outcome: event.outcome, reason: event.reason } }
    }
    if (event.outcome === "done") return close({ ...state, busy: false }, false, "trigger")
    if (event.outcome === "cancelled") return close({ ...state, busy: false }, true, "trigger")
    return { state: { ...state, busy: false, notice: event.reason } }
  }
  if (!state.open) return { state }
  if (event.type === "outside") return close(state, true, null)
  if (event.type === "cancel") return close(state, true, "trigger")
  // A choice is running: it is not interrupted and not repeated.
  if (state.busy) return { state }

  const slots = env.slotsFor(state.path, state.children)

  const back = (): RadialStep => {
    if (!state.path.length) return close(state, true, "trigger")
    const from = env.slotsFor([]).findIndex((s) => s.id === state.path[0])
    return { state: { ...state, path: [], children: undefined, active: from < 0 ? null : from, notice: undefined } }
  }
  const choose = (slot: number, via: RadialVia): RadialStep => {
    const s = slots[slot]
    if (!s || s.disabled) return { state: { ...state, active: via === "keyboard" ? slot : null, notice: s?.disabled } }
    if (s.submenu && !state.path.length && s.id !== undefined) {
      const path = [s.id]
      // The destinations are fixed here, as the places were fixed when the wheel opened.
      const children = env.slotsFor(path).map(place)
      return {
        state: {
          ...state,
          path,
          children,
          active: via === "keyboard" ? firstEnabled(env.slotsFor(path, children)) : null,
          notice: undefined,
        },
      }
    }
    return {
      state: { ...state, active: slot, busy: true, notice: undefined },
      effect: {
        type: "run",
        id: s.id as string,
        ...(s.identity === undefined ? {} : { identity: s.identity }),
        ...(s.alias === undefined ? {} : { alias: s.alias }),
        path: state.path,
        slot,
        via,
        epoch: state.epoch,
      },
    }
  }

  switch (event.type) {
    case "point": {
      const at = typeof event.at === "number" && !slots[event.at]?.disabled ? event.at : null
      return { state: { ...state, active: at } }
    }
    case "release": {
      if (event.at === undefined) return close(state, true, "trigger")
      if (event.at === "hub") return back()
      return choose(event.at, event.via ?? "pointer")
    }
    case "key": {
      const key = event.key
      if (key === "Escape" || key === "Backspace") return back()
      if (key === "Enter" || key === " ") return state.active === null ? { state } : choose(state.active, "keyboard")
      if (/^[1-9]$/.test(key)) return Number(key) <= env.count ? choose(Number(key) - 1, "keyboard") : { state }
      const step = key === "Tab" ? (event.shift ? "ArrowLeft" : "ArrowRight") : key
      if (/^(Arrow(Left|Right|Up|Down)|Home|End)$/.test(step)) {
        const next = stepNearby(targets(slots), state.active ?? -1, step)
        return { state: { ...state, active: next < 0 ? null : next } }
      }
      return { state }
    }
  }
}

/** What running a choice leaves behind: one record of what ran, for the app to show or keep. Not stored here. */
export interface RadialReceipt {
  readonly actionId: string
  readonly childId?: string
  readonly ref: string
  readonly kind: string
  readonly slot: number
  readonly via: RadialVia
}

/** How a choice ended: it ran (a receipt), its owner declined it, or it was refused or failed. */
export type RadialOutcome = { receipt: RadialReceipt } | { cancelled: true } | { rejected: string }

/**
 * Run the chosen action, once. `actions` is read at this moment, not when the wheel was drawn, so a
 * withdrawn or replaced registration is refused (nothing runs, the selection is untouched) and a
 * replacement runs in place of the one that was drawn.
 */
export async function runRadialChoice<O extends RadialObject, C>(input: {
  actions: readonly RadialActionLike<O, C>[]
  obj: O
  ctx: C
  path: readonly string[]
  id: string
  /** The choice's identity and alias, when its place had them: the run is that destination or nothing. */
  identity?: string
  alias?: string
  slot: number
  via: RadialVia
  /** What to call a missing choice; its id by default. */
  label?: string
  /** The object's reference as the app writes it; `obj.id` by default. */
  ref?: string
}): Promise<RadialOutcome> {
  const { actions, obj, ctx, path, id, slot, via } = input
  const gone = (label: string): RadialOutcome => ({ rejected: `${label} is no longer available.` })
  const parent = path.length ? actions.find((a) => a.id === path[0]) : undefined
  if (path.length && !parent) return gone(input.label ?? path[0])
  let run: ((obj: O, ctx: C) => RadialRunResult | Promise<RadialRunResult>) | undefined
  let childId: string | undefined
  if (parent) {
    const child = findDestination(parent, { id, identity: input.identity, alias: input.alias })
    if (!child) return gone(input.label ?? id)
    if (!applies(child.when, obj)) return { rejected: `${child.label} is not available for this object.` }
    run = child.run
    childId = child.id
  } else {
    const action = actions.find((a) => a.id === id)
    if (!action) return gone(input.label ?? id)
    if (!action.run) return { rejected: `${action.label} has nothing to run.` }
    run = action.run
  }
  let result: RadialRunResult
  try {
    result = await run(obj, ctx)
  } catch (error) {
    return { rejected: error instanceof Error ? error.message : "That action failed." }
  }
  // The action's own answer (Object Actions' result contract): a receipt is for a run that finished.
  if (result && result.status === "cancelled") return { cancelled: true }
  if (result && result.status === "failed") return { rejected: result.reason ?? "That action failed." }
  return {
    receipt: {
      actionId: parent?.id ?? id,
      ...(childId !== undefined && { childId }),
      ref: input.ref ?? obj.id,
      kind: obj.kind,
      slot,
      via,
    },
  }
}

/**
 * Carry out a `run` effect and say how it ended, as the event to give `radialStep` and, only when it
 * ran, its receipt. The actions are read now (`actions` is a function), not when the wheel was drawn.
 * Undefined when the gate was already running a choice (a repeat, ignored). One call is one run: it
 * ends once, and `epoch` ties that end to the opening that started it.
 */
export async function performRadialRun<O extends RadialObject, C>(
  effect: Extract<RadialEffect, { type: "run" }>,
  input: {
    actions: () => readonly RadialActionLike<O, C>[]
    obj: O
    ctx: C
    gate: ReturnType<typeof radialGate>
    label?: string
    ref?: string
  },
): Promise<{ event: Extract<RadialEvent, { type: "settled" }>; receipt?: RadialReceipt } | undefined> {
  const outcome = await input.gate.run(() =>
    runRadialChoice({
      actions: input.actions(),
      obj: input.obj,
      ctx: input.ctx,
      path: effect.path,
      id: effect.id,
      identity: effect.identity,
      alias: effect.alias,
      slot: effect.slot,
      via: effect.via,
      label: input.label,
      ref: input.ref,
    }),
  )
  if ("ignored" in outcome) return undefined
  const { epoch } = effect
  if ("receipt" in outcome) return { receipt: outcome.receipt, event: { type: "settled", epoch, outcome: "done" } }
  if ("cancelled" in outcome) return { event: { type: "settled", epoch, outcome: "cancelled" } }
  return { event: { type: "settled", epoch, outcome: "rejected", reason: outcome.rejected } }
}

/** Lets one choice run at a time: a second while the first is running is ignored, not queued. */
export function radialGate() {
  let running = false
  return {
    async run<T>(fn: () => Promise<T>): Promise<T | { ignored: true }> {
      if (running) return { ignored: true }
      running = true
      try {
        return await fn()
      } finally {
        running = false
      }
    },
  }
}
