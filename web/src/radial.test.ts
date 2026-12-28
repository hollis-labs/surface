import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { describe, it } from "node:test"
import { SPECIMENS } from "./gallery/catalogue.ts"

// The radial presentation is a second way to choose among an object's registered Object Actions
// (docs/authoring.md: one action for click, keyboard, menu and nearby drag). Its model is
// framework-free, like nearby-model.ts, so the rules are tested here; the drawing and the pointer
// and focus behaviour are checked in a browser (the gallery specimen, and a consuming app).
//
// The fixture is the synthetic selection "manifold-context-v1": two items, two destinations
// (Drop Pad enabled, Review enabled until the event "disable review"), no real data.
const SELECTION = Object.freeze({
  kind: "link",
  id: "fixture:item-A",
  title: "Alpha",
  url: "https://example.invalid/alpha",
  meta: Object.freeze({ revision: 1, window: "reader", mode: "read" }),
})
const OTHER = Object.freeze({
  kind: "text",
  id: "fixture:item-B",
  title: "Bravo",
  meta: Object.freeze({ revision: 1 }),
})

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8")
const load = () => import("./sdk/radial-model.ts")

type Obj = { kind: string; id: string; title?: string; url?: string; meta?: Record<string, unknown> }
type Ctx = { notify: (m: string) => void }
type Child = { id: string; label: string; when?: (o: Obj) => boolean; run: (o: Obj, c: Ctx) => void | Promise<void> }
type Action = {
  id: string
  label: string
  icon?: string
  children?: Child[]
  when?: (o: Obj) => boolean
  run?: (o: Obj, c: Ctx) => void | Promise<void>
}

/** The same per-registration identity as registerObjectAction (objectActions.ts): a replaced or
 * removed registration's callbacks do nothing, and its old disposer cannot remove the new one. */
function registry() {
  const live = new Map<string, Action>()
  const ran: string[] = []
  const register = (action: Action): (() => void) => {
    const current = () => live.get(action.id) === registered
    const registered: Action = {
      ...action,
      run: action.run ? (o, c) => (current() ? action.run?.(o, c) : undefined) : undefined,
      children: action.children?.map((ch) => ({ ...ch, run: (o, c) => (current() ? ch.run(o, c) : undefined) })),
    }
    live.set(action.id, registered)
    return () => {
      if (current()) live.delete(action.id)
    }
  }
  // getObjectActions(): applicable actions only, in registration order.
  const actions = (o: Obj): Action[] => [...live.values()].filter((a) => (a.when ? a.when(o) : true))
  return { register, actions, ran, live }
}

function fixtureActions(r: ReturnType<typeof registry>, opts: { review?: () => boolean } = {}) {
  const reviewOn = opts.review ?? (() => true)
  r.register({ id: "fx.open", label: "Open", icon: "external-link", run: () => void r.ran.push("open") })
  r.register({
    id: "fx.send",
    label: "Send to…",
    icon: "send",
    children: [
      { id: "pad", label: "Drop Pad", run: () => void r.ran.push("pad") },
      { id: "review", label: "Review", when: reviewOn, run: () => void r.ran.push("review") },
    ],
  })
  r.register({ id: "fx.copy", label: "Copy link", icon: "link", run: () => void r.ran.push("copy") })
}

describe("radial presentation: public export and specimen", () => {
  it("exports RadialActions from the page SDK", () => {
    const sdk = read("./sdk/index.ts")
    assert.match(sdk, /RadialActions[\s\S]*from "\.\/radial"/, "sdk/index.ts re-exports RadialActions from ./radial")
    assert.match(sdk, /type RadialActionsProps/, "its props type is public too")
    assert.ok(read("./sdk/radial.tsx").includes("export function RadialActions"), "sdk/radial.tsx defines it")
  })

  it("is drawn by a registry item and shown by a populated gallery specimen", () => {
    const items = (JSON.parse(read("../../registry/registry.json")) as { items: { name: string }[] }).items
    assert.ok(
      items.some((i) => i.name === "radial-menu"),
      "registry item radial-menu",
    )
    const spec = SPECIMENS.find((s) => s.id === "display/radial-actions")
    assert.ok(spec, "specimen display/radial-actions in the catalogue")
    assert.equal(spec.item, "radial-menu")
    assert.ok(JSON.parse(read("./gallery/specimen-ids.json")).includes("display/radial-actions"))
  })
})

describe("radial slots", () => {
  for (const count of [4, 8] as const) {
    it(`${count} slots sit clockwise from north and never move`, async () => {
      const m = await load()
      const places = Array.from({ length: count }, (_, i) => m.radialPlace(i, count))
      // slot 0 is straight up; the next is clockwise (to the right of it).
      assert.ok(Math.abs(places[0].left - 50) < 1e-9 && places[0].top < 50)
      assert.ok(places[1].left > 50)
      assert.ok(
        places[count / 2].top > 50 && Math.abs(places[count / 2].left - 50) < 1e-9,
        "opposite slot is straight down",
      )
      const r = fixtureRegistry(count)
      const before = m.radialSlots({ actions: r.actions(SELECTION), obj: SELECTION, count, layout: r.layout })
      assert.equal(before.length, count)
      assert.deepEqual(
        before.map((s) => s.slot),
        Array.from({ length: count }, (_, i) => i),
      )
      assert.deepEqual(
        before.map((s) => s.key),
        Array.from({ length: count }, (_, i) => String(i + 1)),
      )
      // Another action goes away: nobody else moves into its place.
      r.live.delete("fx.open")
      const after = m.radialSlots({ actions: r.actions(SELECTION), obj: SELECTION, count, layout: r.layout })
      assert.equal(after[0].id, "fx.open", "the slot keeps its place")
      assert.ok(after[0].disabled, "…and says it is unavailable")
      for (let i = 1; i < count; i++) assert.equal(after[i].id, before[i].id, `slot ${i} unchanged`)
    })
  }

  it("derives a layout from the actions' own order, one per slot, without inventing slots", async () => {
    const m = await load()
    const r = registry()
    fixtureActions(r)
    const layout = m.radialLayout(r.actions(SELECTION), 4)
    assert.deepEqual(
      layout.map((p) => p?.id ?? null),
      ["fx.open", "fx.send", "fx.copy", null],
    )
    assert.equal(layout[1]?.submenu, true)
    assert.equal(m.radialLayout(r.actions(SELECTION), 8).length, 8)
  })

  it("marks a disabled destination and a missing target, in place", async () => {
    const m = await load()
    let reviewOn = true
    const r = registry()
    fixtureActions(r, { review: () => reviewOn })
    const layout = m.radialLayout(r.actions(SELECTION), 4)
    reviewOn = false // event: "disable review"
    const sub = m.radialSlots({ actions: r.actions(SELECTION), obj: SELECTION, count: 4, layout, path: ["fx.send"] })
    assert.equal(sub[0].id, "pad")
    assert.equal(sub[0].disabled, undefined)
    assert.equal(sub[1].id, "review")
    assert.match(sub[1].disabled ?? "", /Review/, "disabled, with a reason, still at slot 1")
    assert.equal(sub[2].id, undefined, "unused places are empty")
    assert.ok(sub[2].disabled, "…and cannot be chosen")
    // Laid out from ids, a place still carries its label once its action is withdrawn.
    const fromIds = m.radialLayout(r.actions(SELECTION), 4, ["fx.open", "fx.send", null, "fx.gone"])
    assert.deepEqual(
      fromIds.map((p) => p && [p.id, p.label]),
      [["fx.open", "Open"], ["fx.send", "Send to…"], null, ["fx.gone", "fx.gone"]],
    )
    // …and an app can name a place that was never registered, so it does not show as its id.
    const named = m.radialLayout(r.actions(SELECTION), 4, [
      { id: "fx.open" },
      null,
      { id: "fx.pub", label: "Publish" },
      null,
    ])
    assert.deepEqual(
      named.map((p) => p && [p.id, p.label]),
      [["fx.open", "Open"], null, ["fx.pub", "Publish"], null],
    )
    r.live.delete("fx.send") // the provider went away
    const top = m.radialSlots({ actions: r.actions(SELECTION), obj: SELECTION, count: 4, layout })
    assert.equal(top[1].id, "fx.send")
    assert.match(top[1].disabled ?? "", /no longer available/)
    const gone = m.radialSlots({ actions: r.actions(SELECTION), obj: SELECTION, count: 4, layout: fromIds })
    assert.equal(gone[1].disabled, "Send to… is no longer available.", "named by its label, not its id")
  })
})

function fixtureRegistry(count: 4 | 8) {
  const r = registry()
  fixtureActions(r)
  for (let i = 0; i < count - 3; i++) r.register({ id: `fx.more${i}`, label: `More ${i}`, run: () => {} })
  return {
    ...r,
    layout: ["fx.open", "fx.send", "fx.copy", ...Array.from({ length: count - 3 }, (_, i) => `fx.more${i}`)].slice(
      0,
      count,
    ),
  }
}

describe("radial geometry (pointer and touch)", () => {
  it("maps a point to a slot, the hub, or nothing", async () => {
    const m = await load()
    const size = 400
    assert.equal(m.radialSlotAt({ dx: 0, dy: -150, size }, 4), 0, "above the centre is slot 0")
    assert.equal(m.radialSlotAt({ dx: 150, dy: 0, size }, 4), 1)
    assert.equal(m.radialSlotAt({ dx: 0, dy: 150, size }, 4), 2)
    assert.equal(m.radialSlotAt({ dx: -150, dy: 0, size }, 4), 3)
    assert.equal(m.radialSlotAt({ dx: 106, dy: -106, size }, 8), 1, "north-east of eight")
    assert.equal(m.radialSlotAt({ dx: 5, dy: 5, size }, 4), "hub")
    assert.equal(m.radialSlotAt({ dx: 0, dy: -300, size }, 4), undefined, "beyond the rim")
  })
})

function open(m: Awaited<ReturnType<typeof load>>, r: ReturnType<typeof fixtureRegistry>, count: 4 | 8 = 4) {
  const env = {
    count,
    slotsFor: (path: readonly string[]) =>
      m.radialSlots({ actions: r.actions(SELECTION), obj: SELECTION, count, layout: r.layout, path }),
  }
  return { env, step: m.radialStep }
}

describe("radial interaction", () => {
  it("opens a nested action and Back returns to its slot", async () => {
    const m = await load()
    const r = fixtureRegistry(4)
    const { env, step } = open(m, r)
    const s = step(m.radialClosed(), { type: "open", via: "pointer" }, env).state
    assert.equal(s.open, true)
    const entered = step(s, { type: "release", at: 1 }, env)
    assert.deepEqual(entered.state.path, ["fx.send"], "a submenu opens instead of running")
    assert.equal(entered.effect, undefined)
    assert.deepEqual(
      env.slotsFor(entered.state.path).map((x) => x.id),
      ["pad", "review", undefined, undefined],
    )
    // The hub is Back inside a submenu; Escape is Back too, and neither closes the wheel.
    const hub = step(entered.state, { type: "release", at: "hub" }, env)
    assert.deepEqual(hub.state.path, [])
    assert.equal(hub.state.open, true)
    assert.equal(hub.state.active, 1, "the slot you came from is current again")
    const esc = step(entered.state, { type: "key", key: "Escape" }, env)
    assert.deepEqual(esc.state.path, [])
    assert.equal(esc.state.open, true)
    assert.equal(esc.effect, undefined)
    // Escape at the top closes and cancels.
    assert.deepEqual(step(esc.state, { type: "key", key: "Escape" }, env).effect, {
      type: "close",
      cancelled: true,
      focus: "trigger",
    })
  })

  it("does not run a disabled or empty slot", async () => {
    const m = await load()
    const r = fixtureRegistry(4)
    const { env, step } = open(m, r)
    let s = step(m.radialClosed(), { type: "open", via: "pointer" }, env).state
    s = step(s, { type: "release", at: 1 }, env).state // into "Send to…"
    r.live.get("fx.send")?.children?.splice(1, 1, { id: "review", label: "Review", when: () => false, run: () => {} })
    const off = step(s, { type: "release", at: 1 }, env)
    assert.equal(off.effect, undefined, "disabled: no run")
    assert.equal(off.state.open, true)
    assert.match(off.state.notice ?? "", /Review/)
    const empty = step(s, { type: "release", at: 3 }, env)
    assert.equal(empty.effect, undefined, "an empty place: no run")
  })

  it("cancels when the pointer is released off a target", async () => {
    const m = await load()
    const r = fixtureRegistry(4)
    const { env, step } = open(m, r)
    const s = step(m.radialClosed(), { type: "open", via: "pointer" }, env).state
    const hovering = step(s, { type: "point", at: 2 }, env).state
    assert.equal(hovering.active, 2)
    const off = step(hovering, { type: "release", at: undefined }, env)
    assert.deepEqual(off.effect, { type: "close", cancelled: true, focus: "trigger" })
    assert.equal(off.state.open, false)
    // The pointer's own cancel (touch interrupted) and a press outside do the same.
    assert.equal(step(hovering, { type: "cancel" }, env).effect?.type, "close")
    assert.deepEqual(step(hovering, { type: "outside" }, env).effect, { type: "close", cancelled: true, focus: null })
    // A release on the hub at the top is not a choice either.
    assert.equal(step(hovering, { type: "release", at: "hub" }, env).effect?.type, "close")
  })

  it("activates from the keyboard, Escape cancels, and focus returns to the trigger", async () => {
    const m = await load()
    const r = fixtureRegistry(4)
    const { env, step } = open(m, r)
    let s = step(m.radialClosed(), { type: "open", via: "keyboard" }, env).state
    assert.equal(s.active, 0, "keyboard opens on the first available slot")
    s = step(s, { type: "key", key: "ArrowRight" }, env).state
    assert.equal(s.active, 1)
    s = step(s, { type: "key", key: "ArrowLeft" }, env).state
    assert.equal(s.active, 0)
    s = step(s, { type: "key", key: "ArrowLeft" }, env).state
    assert.equal(s.active, 3, "arrows wrap from the first slot to the last")
    s = step(s, { type: "key", key: "ArrowLeft" }, env).state
    assert.equal(s.active, 2)
    // A disabled slot is skipped, not stopped on.
    r.live.delete("fx.more0")
    assert.equal(
      step(s, { type: "key", key: "ArrowRight" }, env).state.active,
      0,
      "…the withdrawn slot 3 is jumped over",
    )
    const digit = step(s, { type: "key", key: "3" }, env)
    assert.deepEqual(digit.effect, { type: "run", id: "fx.copy", path: [], slot: 2, via: "keyboard" })
    const enter = step(s, { type: "key", key: "Enter" }, env)
    assert.deepEqual(enter.effect, { type: "run", id: "fx.copy", path: [], slot: 2, via: "keyboard" })
    assert.deepEqual(step(s, { type: "key", key: " " }, env).effect, enter.effect)
    // Once run, a finished choice closes and hands focus back.
    const done = step(enter.state, { type: "settled", outcome: "done" }, env)
    assert.deepEqual(done.effect, { type: "close", cancelled: false, focus: "trigger" })
    assert.equal(done.state.open, false)
    // Escape from the keyboard also returns focus.
    assert.deepEqual(step(s, { type: "key", key: "Escape" }, env).effect, {
      type: "close",
      cancelled: true,
      focus: "trigger",
    })
  })

  it("ignores a second activation while the first is running", async () => {
    const m = await load()
    const r = fixtureRegistry(4)
    const { env, step } = open(m, r)
    const s = step(m.radialClosed(), { type: "open", via: "keyboard" }, env).state
    const first = step(s, { type: "key", key: "1" }, env)
    assert.equal(first.effect?.type, "run")
    const second = step(first.state, { type: "key", key: "Enter" }, env)
    assert.equal(second.effect, undefined)
    const click = step(first.state, { type: "release", at: 0 }, env)
    assert.equal(click.effect, undefined)
  })
})

describe("radial execution", () => {
  it("replacing a registration while open: the stale command cannot fire", async () => {
    const m = await load()
    const r = registry()
    const calls: string[] = []
    const dispose = r.register({ id: "fx.open", label: "Open", run: () => void calls.push("old") })
    const layout = m.radialLayout(r.actions(SELECTION), 4)
    const retained = r.live.get("fx.open")?.run // what an open wheel captured when it was drawn
    r.register({ id: "fx.open", label: "Open", run: () => void calls.push("new") }) // "replace provider"
    dispose() // the old disposer must not remove the replacement
    await retained?.(SELECTION, { notify() {} }) // "invoke retained callback"
    assert.deepEqual(calls, [], "the retained callback does nothing")
    const out = await m.runRadialChoice({
      actions: r.actions(SELECTION),
      obj: SELECTION,
      ctx: { notify() {} },
      path: [],
      id: "fx.open",
      slot: 0,
      via: "pointer",
      layout,
    })
    assert.deepEqual(calls, ["new"], "the choice runs the current registration, once")
    assert.ok("receipt" in out)
  })

  it("runs exactly one confirmed execution and produces one receipt", async () => {
    const m = await load()
    const r = registry()
    fixtureActions(r)
    const input = {
      actions: r.actions(SELECTION),
      obj: SELECTION,
      ctx: { notify() {} },
      path: ["fx.send"],
      id: "pad",
      slot: 0,
      via: "keyboard" as const,
    }
    const gate = m.radialGate()
    const [a, b] = await Promise.all([
      gate.run(() => m.runRadialChoice(input)),
      gate.run(() => m.runRadialChoice(input)),
    ])
    assert.deepEqual(r.ran, ["pad"], "one execution")
    const receipts = [a, b].filter((o) => o && "receipt" in o)
    assert.equal(receipts.length, 1, "one receipt")
    assert.deepEqual((receipts[0] as { receipt: unknown }).receipt, {
      actionId: "fx.send",
      childId: "pad",
      ref: "fixture:item-A",
      kind: "link",
      slot: 0,
      via: "keyboard",
    })
  })

  it("leaves the selection intact and runs nothing when the target is unavailable", async () => {
    const m = await load()
    const r = registry()
    let reviewOn = true
    fixtureActions(r, { review: () => reviewOn })
    reviewOn = false
    const before = JSON.stringify(SELECTION)
    const gone = await m.runRadialChoice({
      actions: r.actions(SELECTION),
      obj: SELECTION,
      ctx: { notify() {} },
      path: ["fx.send"],
      id: "review",
      slot: 1,
      via: "pointer",
    })
    assert.ok("rejected" in gone && /Review/.test(gone.rejected))
    const withdrawn = await m.runRadialChoice({
      actions: [],
      obj: SELECTION,
      ctx: { notify() {} },
      path: [],
      id: "fx.open",
      slot: 0,
      via: "pointer",
    })
    assert.ok("rejected" in withdrawn)
    assert.deepEqual(r.ran, [], "nothing ran")
    assert.equal(JSON.stringify(SELECTION), before, "the selection is untouched")
    assert.notEqual(OTHER.id, SELECTION.id) // "select item-B" does not alter item-A either
    // The wheel stays open on the same place and says why, so the owner can choose again.
    const env = { count: 4 as const, slotsFor: () => [] }
    const state = { open: true, path: ["fx.send"], active: 1, busy: true }
    const settled = m.radialStep(
      state,
      { type: "settled", outcome: "rejected", reason: "Review is no longer available." },
      env,
    )
    assert.equal(settled.effect, undefined)
    assert.deepEqual(
      { ...settled.state, notice: undefined },
      { open: true, path: ["fx.send"], active: 1, busy: false, notice: undefined },
    )
    assert.equal(settled.state.notice, "Review is no longer available.")
  })
})
