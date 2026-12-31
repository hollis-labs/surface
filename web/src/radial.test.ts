import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { describe, it } from "node:test"
import { SPECIMENS } from "./gallery/catalogue.ts"
import { sendToAction } from "./sdk/send-action.ts"
import { getSendRequest, registerSendTargets, type SendTarget } from "./sdk/send-targets.ts"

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
    assert.deepEqual(digit.effect, { type: "run", id: "fx.copy", path: [], slot: 2, via: "keyboard", epoch: 1 })
    const enter = step(s, { type: "key", key: "Enter" }, env)
    assert.deepEqual(enter.effect, { type: "run", id: "fx.copy", path: [], slot: 2, via: "keyboard", epoch: 1 })
    assert.deepEqual(step(s, { type: "key", key: " " }, env).effect, enter.effect)
    // Once run, a finished choice closes and hands focus back.
    const done = step(enter.state, { type: "settled", epoch: 1, outcome: "done" }, env)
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
    const state = { open: true, path: ["fx.send"], active: 1, busy: true, epoch: 1 }
    const settled = m.radialStep(
      state,
      { type: "settled", epoch: 1, outcome: "rejected", reason: "Review is no longer available." },
      env,
    )
    assert.equal(settled.effect, undefined)
    assert.deepEqual(
      { ...settled.state, notice: undefined },
      { open: true, path: ["fx.send"], active: 1, busy: false, notice: undefined, epoch: 1 },
    )
    assert.equal(settled.state.notice, "Review is no longer available.")
  })
})

// ---- S2 review findings on #219 (Manifold Studio, 2026-12-28) ----------------------------------

const tick = () => new Promise((r) => setTimeout(r, 0))
const fmt = (o: { kind: string; id: string }) => `${o.kind}:${o.id}`
const SEND = "builtin.send-to-target"
const ctx = { notify() {} } as never

/** The real built-in "Send to…" Object Action (send-action.ts), read live like getObjectActions does. */
const realSend = () => sendToAction(SELECTION, fmt) as never

function target(id: string, how: "ok" | "fail" = "ok") {
  const sent: unknown[] = []
  const t: SendTarget = {
    id,
    label: `Target ${id}`,
    send: async (o) => {
      if (how === "fail") throw new Error(`${id} refused it`)
      sent.push(o)
    },
  }
  return { t, sent }
}

/** Runs the wheel's choice through the real action and the real confirmation, and waits for the dialog. */
async function chooseSend(m: Awaited<ReturnType<typeof load>>, id: string) {
  let settled = false
  const outcome = m
    .runRadialChoice({
      actions: realSend(),
      obj: SELECTION,
      ctx,
      path: [SEND],
      id: `send-to.${id}`,
      slot: 0,
      via: "keyboard",
    })
    .finally(() => {
      settled = true
    })
  await tick()
  await tick()
  return { outcome, settled: () => settled }
}

describe("finding 1: a receipt only for a confirmed, successful run (real Send to…)", () => {
  it("Cancel: no send, no receipt, and nothing is reported while the dialog is open", async () => {
    const m = await load()
    const a = target("a")
    const off = registerSendTargets(() => [a.t])
    try {
      const { outcome, settled } = await chooseSend(m, "a")
      assert.ok(getSendRequest(), "the owner is being asked")
      assert.equal(settled(), false, "no outcome while the confirmation is pending")
      getSendRequest()?.answer(false)
      const out = await outcome
      assert.ok(!("receipt" in out), "no receipt for a cancelled send")
      assert.ok("cancelled" in out, "the cancel is the outcome")
      assert.equal(a.sent.length, 0)
    } finally {
      getSendRequest()?.answer(false)
      off()
    }
  })

  it("failure: the target refuses, no receipt, and the reason is the outcome", async () => {
    const m = await load()
    const a = target("a", "fail")
    const off = registerSendTargets(() => [a.t])
    try {
      const { outcome, settled } = await chooseSend(m, "a")
      assert.equal(settled(), false)
      getSendRequest()?.answer(true)
      const out = await outcome
      assert.ok(!("receipt" in out), "no receipt for a failed send")
      assert.ok("rejected" in out && /a refused it/.test(out.rejected), JSON.stringify(out))
    } finally {
      getSendRequest()?.answer(false)
      off()
    }
  })

  it("success: one send and one receipt", async () => {
    const m = await load()
    const a = target("a")
    const off = registerSendTargets(() => [a.t])
    try {
      const { outcome, settled } = await chooseSend(m, "a")
      assert.equal(settled(), false)
      getSendRequest()?.answer(true)
      const out = await outcome
      assert.ok("receipt" in out, JSON.stringify(out))
      assert.deepEqual(a.sent, [SELECTION], "sent once")
      assert.equal(out.receipt.childId, "send-to.a")
    } finally {
      getSendRequest()?.answer(false)
      off()
    }
  })

  it("cancel / failure / success give 0 / 0 / 1 receipts in all", async () => {
    const m = await load()
    const ok = target("ok")
    const bad = target("bad", "fail")
    const off = registerSendTargets(() => [ok.t, bad.t])
    let receipts = 0
    try {
      for (const [id, answer] of [
        ["ok", false],
        ["bad", true],
        ["ok", true],
      ] as const) {
        const { outcome } = await chooseSend(m, id)
        getSendRequest()?.answer(answer)
        if ("receipt" in (await outcome)) receipts++
      }
      assert.equal(receipts, 1)
      assert.equal(ok.sent.length, 1)
    } finally {
      getSendRequest()?.answer(false)
      off()
    }
  })

  it("any action may answer with the shared outcome: cancelled and failed are not receipts", async () => {
    const m = await load()
    const r = registry()
    r.register({ id: "fx.no", label: "No", run: () => ({ status: "cancelled" }) as never })
    r.register({ id: "fx.bad", label: "Bad", run: async () => ({ status: "failed", reason: "It broke." }) as never })
    r.register({ id: "fx.yes", label: "Yes", run: async () => ({ status: "done" }) as never })
    r.register({ id: "fx.void", label: "Void", run: () => {} })
    const go = (id: string) =>
      m.runRadialChoice({ actions: r.actions(SELECTION), obj: SELECTION, ctx, path: [], id, slot: 0, via: "pointer" })
    assert.ok("cancelled" in (await go("fx.no")))
    assert.deepEqual(await go("fx.bad"), { rejected: "It broke." })
    assert.ok("receipt" in (await go("fx.yes")))
    assert.ok("receipt" in (await go("fx.void")), "an action that just finishes has finished")
  })
})

/** The wheel's places as the model draws them for the real Send action, read live. */
function sendWheel(m: Awaited<ReturnType<typeof load>>, count: 4 | 8 = 4) {
  const layout = m.radialLayout(realSend(), count)
  const env = {
    count,
    slotsFor: (path: readonly string[], children?: unknown) =>
      m.radialSlots({ actions: realSend(), obj: SELECTION, count, layout, path, children } as never),
  }
  return { env, step: m.radialStep }
}

describe("finding 2: targets are frozen per submenu and resolved by id", () => {
  for (const how of ["keyboard", "pointer"] as const) {
    it(`removed while open (${how}): its place stays, disabled, and nothing else fires`, async () => {
      const m = await load()
      const a = target("A")
      const b = target("B")
      const offA = registerSendTargets(() => [a.t])
      const offB = registerSendTargets(() => [b.t])
      try {
        const { env, step } = sendWheel(m)
        let s = step(m.radialClosed(), { type: "open", via: how }, env).state
        s = step(s, how === "keyboard" ? { type: "key", key: "1" } : { type: "release", at: 0 }, env).state
        assert.deepEqual(s.path, [SEND], "inside Send to…")
        offA() // target A is removed while the wheel is open
        const slots = env.slotsFor(s.path, (s as { children?: unknown }).children)
        assert.equal(slots[0].label, "Target A", "A keeps its place and its name")
        assert.match(slots[0].disabled ?? "", /no longer available/, "…disabled")
        assert.equal(slots[1].label, "Target B", "B has not moved up")
        const press = step(s, how === "keyboard" ? { type: "key", key: "1" } : { type: "release", at: 0 }, env)
        assert.equal(press.effect, undefined, "nothing fires")
        assert.match(press.state.notice ?? "", /Target A/)
        const second = step(s, how === "keyboard" ? { type: "key", key: "2" } : { type: "release", at: 1 }, env)
        assert.equal(second.effect?.type, "run")
        assert.equal((second.effect as { id: string }).id, "send-to.B", "place 2 is still B")
      } finally {
        offA()
        offB()
      }
    })

    it(`reordered while open (${how}): a place still means the target it showed`, async () => {
      const m = await load()
      const a = target("A")
      const b = target("B")
      let offA = registerSendTargets(() => [a.t])
      const offB = registerSendTargets(() => [b.t])
      try {
        const { env, step } = sendWheel(m)
        let s = step(m.radialClosed(), { type: "open", via: how }, env).state
        s = step(s, how === "keyboard" ? { type: "key", key: "1" } : { type: "release", at: 0 }, env).state
        offA()
        offA = registerSendTargets(() => [a.t]) // A is back, now after B
        assert.deepEqual(
          realSend()[0].children.map((c: { id: string }) => c.id),
          ["send-to.B", "send-to.A"],
          "the live order has changed",
        )
        const press = step(s, how === "keyboard" ? { type: "key", key: "1" } : { type: "release", at: 0 }, env)
        assert.equal((press.effect as { id: string }).id, "send-to.A", "place 1 is still A")
        const second = step(s, how === "keyboard" ? { type: "key", key: "2" } : { type: "release", at: 1 }, env)
        assert.equal((second.effect as { id: string }).id, "send-to.B", "place 2 is still B")
      } finally {
        offA()
        offB()
      }
    })
  }

  it('two providers that both offer "inbox": each place is its own provider\'s, and removal leaves the other where it was', async () => {
    const m = await load()
    const mk = (label: string) => {
      const sent: unknown[] = []
      const t: SendTarget = { id: "inbox", label, send: async (o) => void sent.push(o) }
      return { t, sent }
    }
    const a = mk("A")
    const b = mk("B")
    const offA = registerSendTargets(() => [a.t])
    const offB = registerSendTargets(() => [b.t])
    try {
      const { env, step } = sendWheel(m)
      let s = step(m.radialClosed(), { type: "open", via: "keyboard" }, env).state
      s = step(s, { type: "key", key: "1" }, env).state
      assert.deepEqual(s.path, [SEND], "inside Send to…")
      const frozen = (s as { children?: readonly ({ label: string } | null)[] }).children
      assert.deepEqual([frozen?.[0]?.label, frozen?.[1]?.label], ["A", "B"], "frozen places read A, B")
      const live = () => env.slotsFor(s.path, (s as { children?: unknown }).children)
      assert.deepEqual([live()[0].label, live()[1].label], ["A", "B"], "the live places match")
      assert.notEqual(live()[0].id, live()[1].id, "the two destinations have different ids")
      offA() // provider A is withdrawn while the submenu is open
      assert.match(live()[0].disabled ?? "", /no longer available/, "place 1 is disabled")
      assert.equal(live()[0].label, "A")
      assert.equal(live()[1].label, "B", "place 2 is still B")
      assert.equal(live()[1].disabled, undefined)
      const press = step(s, { type: "key", key: "1" }, env)
      assert.equal(press.effect, undefined, "key 1 opens nothing")
      assert.equal(getSendRequest(), null)
      // Key 2 runs B, and only B, through the real action.
      const second = step(s, { type: "key", key: "2" }, env)
      assert.equal(second.effect?.type, "run")
      const eff = second.effect as {
        id: string
        path: readonly string[]
        slot: number
        identity?: string
        alias?: string
      }
      const outcome = m.runRadialChoice({
        actions: realSend(),
        obj: SELECTION,
        ctx,
        path: eff.path,
        id: eff.id,
        identity: eff.identity,
        alias: eff.alias,
        slot: eff.slot,
        via: "keyboard",
      } as never)
      await tick()
      await tick()
      assert.equal(getSendRequest()?.target.label, "B", "the confirmation is B's")
      getSendRequest()?.answer(true)
      await outcome
      assert.equal(a.sent.length, 0)
      assert.equal(b.sent.length, 1)
    } finally {
      getSendRequest()?.answer(false)
      offA()
      offB()
    }
  })

  it("two providers sharing \"inbox\": a place that was A's is never run as B's, even once B stands alone", async () => {
    const m = await load()
    const a: SendTarget = { id: "inbox", label: "A", send: async () => {} }
    const b: SendTarget = { id: "inbox", label: "B", send: async () => {} }
    const offA = registerSendTargets(() => [a])
    const offB = registerSendTargets(() => [b])
    try {
      const { env, step } = sendWheel(m)
      let s = step(m.radialClosed(), { type: "open", via: "keyboard" }, env).state
      s = step(s, { type: "key", key: "1" }, env).state
      const press = step(s, { type: "key", key: "1" }, env) // A's place, still offered
      const eff = press.effect as { id: string; path: readonly string[]; identity?: string; slot: number }
      offA() // A goes before its run is looked up again
      const run = m.runRadialChoice({
        actions: realSend(),
        obj: SELECTION,
        ctx,
        path: eff.path,
        id: eff.id,
        identity: eff.identity,
        alias: eff.alias,
        slot: eff.slot,
        via: "keyboard",
      } as never)
      await tick()
      await tick()
      const asked = getSendRequest()?.target.label // read before answering, so a wrong run fails here
      getSendRequest()?.answer(false)
      const out = await run
      assert.equal(asked, undefined, `a confirmation for ${asked} opened`)
      assert.ok("rejected" in out, JSON.stringify(out))
    } finally {
      getSendRequest()?.answer(false)
      offA()
      offB()
    }
  })

  describe("both providers stay registered; only their eligibility changes (A → A+B → B)", () => {
    // Each offers [{id:"inbox", label, send}] when eligible and [] otherwise: never unregistered.
    const rig = () => {
      const sent: string[] = []
      const mk = (label: string): SendTarget => ({ id: "inbox", label, send: async () => void sent.push(label) })
      const on = { A: true, B: false }
      const a = mk("A")
      const b = mk("B")
      const offA = registerSendTargets(() => (on.A ? [a] : []))
      const offB = registerSendTargets(() => (on.B ? [b] : []))
      return {
        on,
        sent,
        done: () => {
          getSendRequest()?.answer(false)
          offA()
          offB()
        },
      }
    }
    const asks = async (run: Promise<unknown>) => {
      await tick()
      await tick()
      const asked = getSendRequest()?.target.label
      getSendRequest()?.answer(false)
      await run
      return asked
    }

    for (const how of ["keyboard", "pointer"] as const) {
      it(`${how}: slot 1 keeps a disabled A and nothing opens for B until the submenu is reopened`, async () => {
        const m = await load()
        const r = rig()
        try {
          const { env, step } = sendWheel(m)
          const press = (n: number) =>
            how === "keyboard" ? { type: "key" as const, key: String(n + 1) } : { type: "release" as const, at: n }
          let s = step(m.radialClosed(), { type: "open", via: how }, env).state
          s = step(s, press(0), env).state
          assert.deepEqual(s.path, [SEND], "inside Send to… with only A eligible")
          r.on.B = true // B becomes eligible
          r.on.A = false // then A stops being eligible
          const slots = () => env.slotsFor(s.path, (s as { children?: unknown }).children)
          assert.equal(slots()[0].label, "A", "slot 1 is still A")
          assert.match(slots()[0].disabled ?? "", /no longer available/, "…disabled")
          assert.equal(slots()[1].id, undefined, "B has not taken a place")
          const out = step(s, press(0), env)
          assert.equal(out.effect, undefined, "no run is started for B")
          assert.equal(getSendRequest(), null, "no confirmation is open")
          // Reopened, B is reachable.
          let again = step(s, { type: "key", key: "Escape" }, env).state
          again = step(again, how === "keyboard" ? { type: "key", key: "1" } : { type: "release", at: 0 }, env).state
          const fresh = env.slotsFor(again.path, (again as { children?: unknown }).children)
          assert.equal(fresh[0].label, "B", "after reopening, slot 1 is B")
          assert.equal(fresh[0].disabled, undefined)
        } finally {
          r.done()
        }
      })
    }

    it("a choice already pending for A is refused, not run as B", async () => {
      const m = await load()
      const r = rig()
      try {
        const { env, step } = sendWheel(m)
        let s = step(m.radialClosed(), { type: "open", via: "keyboard" }, env).state
        s = step(s, { type: "key", key: "1" }, env).state
        const pressed = step(s, { type: "key", key: "1" }, env) // A's place, still offered: the run starts
        const eff = pressed.effect as {
          type: string
          id: string
          identity?: string
          alias?: string
          path: readonly string[]
          slot: number
        }
        assert.equal(eff.type, "run")
        r.on.B = true
        r.on.A = false // before the run looks its destination up again
        const out = m.runRadialChoice({
          actions: realSend(),
          obj: SELECTION,
          ctx,
          path: eff.path,
          id: eff.id,
          identity: eff.identity,
          alias: eff.alias,
          slot: eff.slot,
          via: "keyboard",
        } as never)
        const asked = await asks(out)
        assert.equal(asked, undefined, `a confirmation for ${asked} opened`)
        assert.equal(r.sent.length, 0)
        assert.ok("rejected" in (await out), JSON.stringify(await out))
      } finally {
        r.done()
      }
    })
  })

  it('a provider withdrawn and another one offering "inbox" under a different name: the place is not run as it', async () => {
    const m = await load()
    const a: SendTarget = { id: "inbox", label: "A", send: async () => {} }
    const b: SendTarget = { id: "inbox", label: "B", send: async () => {} }
    const offA = registerSendTargets(() => [a])
    let offB = () => {}
    try {
      const { env, step } = sendWheel(m)
      let s = step(m.radialClosed(), { type: "open", via: "keyboard" }, env).state
      s = step(s, { type: "key", key: "1" }, env).state
      offA()
      offB = registerSendTargets(() => [b])
      const slots = env.slotsFor(s.path, (s as { children?: unknown }).children)
      assert.equal(slots[0].label, "A")
      assert.match(slots[0].disabled ?? "", /no longer available/)
      assert.equal(step(s, { type: "key", key: "1" }, env).effect, undefined)
    } finally {
      offA()
      offB()
    }
  })

  describe("another provider's target with the same id AND the same label is never A returning (two workspaces' \"Inbox\")", () => {
    const mk = (detail: string, sent: string[]): SendTarget => ({
      id: "inbox",
      label: "Inbox",
      detail,
      send: async () => void sent.push(detail),
    })
    for (const how of ["keyboard", "pointer", "pending"] as const) {
      it(`${how}: A unregistered, B registered with the same id and label: A's place stays disabled and nothing opens for B`, async () => {
        const m = await load()
        const sent: string[] = []
        const a = mk("Workspace A", sent)
        const b = mk("Workspace B", sent)
        const offA = registerSendTargets(() => [a])
        let offB = () => {}
        try {
          const { env, step } = sendWheel(m)
          const via = how === "pointer" ? "pointer" : "keyboard"
          const press = how === "pointer" ? { type: "release" as const, at: 0 } : { type: "key" as const, key: "1" }
          let s = step(m.radialClosed(), { type: "open", via }, env).state
          s = step(s, press, env).state
          assert.deepEqual(s.path, [SEND], "inside Send to… with A offered")
          const pending = step(s, press, env).effect as
            | { type: string; id: string; identity?: string; alias?: string; path: readonly string[]; slot: number }
            | undefined
          offA()
          offB = registerSendTargets(() => [b])
          const slots = env.slotsFor(s.path, (s as { children?: unknown }).children)
          assert.match(slots[0].disabled ?? "", /no longer available/, "A's place is disabled")
          if (how === "pending") {
            if (pending?.type !== "run") throw new Error("A's place did not start a run")
            const out = m.runRadialChoice({
              actions: realSend(),
              obj: SELECTION,
              ctx,
              path: pending.path,
              id: pending.id,
              identity: pending.identity,
              alias: pending.alias,
              slot: pending.slot,
              via: "keyboard",
            } as never)
            await tick()
            await tick()
            const asked = getSendRequest()?.target.detail
            getSendRequest()?.answer(false)
            const res = await out
            assert.equal(asked, undefined, `a confirmation for ${asked} opened`)
            assert.ok("rejected" in res, JSON.stringify(res))
          } else {
            assert.equal(step(s, press, env).effect, undefined, "no run is started for B")
            assert.equal(getSendRequest(), null, "no confirmation is open")
          }
          assert.deepEqual(sent, [])
        } finally {
          getSendRequest()?.answer(false)
          offA()
          offB()
        }
      })
    }

    it("the same target object registered anew is A returning: its place is found again", async () => {
      const m = await load()
      const sent: string[] = []
      const a = mk("Workspace A", sent)
      let off = registerSendTargets(() => [a])
      try {
        const { env, step } = sendWheel(m)
        let s = step(m.radialClosed(), { type: "open", via: "keyboard" }, env).state
        s = step(s, { type: "key", key: "1" }, env).state
        off()
        off = registerSendTargets(() => [a]) // same object, new registration
        const slots = env.slotsFor(s.path, (s as { children?: unknown }).children)
        assert.equal(slots[0].disabled, undefined, "the place is A again")
        assert.equal(slots[0].label, "Inbox")
      } finally {
        getSendRequest()?.answer(false)
        off()
      }
    })
  })

  it("a target added while open does not take a place; going Back and in again shows it", async () => {
    const m = await load()
    const a = target("A")
    const c = target("C")
    const offA = registerSendTargets(() => [a.t])
    let offC = () => {}
    try {
      const { env, step } = sendWheel(m)
      let s = step(m.radialClosed(), { type: "open", via: "keyboard" }, env).state
      s = step(s, { type: "key", key: "1" }, env).state
      offC = registerSendTargets(() => [c.t])
      const ids = () => env.slotsFor(s.path, (s as { children?: unknown }).children).map((x) => x.id)
      assert.deepEqual(ids(), ["send-to.A", undefined, undefined, undefined])
      s = step(s, { type: "key", key: "Escape" }, env).state
      s = step(s, { type: "key", key: "1" }, env).state
      assert.deepEqual(ids(), ["send-to.A", "send-to.C", undefined, undefined])
    } finally {
      offA()
      offC()
    }
  })

  it("a target that no longer applies to the object is disabled where it was, and not run", async () => {
    const m = await load()
    let reviewOn = true
    const r = registry()
    fixtureActions(r, { review: () => reviewOn })
    const layout = m.radialLayout(r.actions(SELECTION), 4)
    const env = {
      count: 4 as const,
      slotsFor: (path: readonly string[], children?: unknown) =>
        m.radialSlots({ actions: r.actions(SELECTION), obj: SELECTION, count: 4, layout, path, children } as never),
    }
    let s = m.radialStep(m.radialClosed(), { type: "open", via: "keyboard" }, env).state
    s = m.radialStep(s, { type: "key", key: "2" }, env).state
    reviewOn = false
    const press = m.radialStep(s, { type: "key", key: "2" }, env)
    assert.equal(press.effect, undefined)
    assert.match(press.state.notice ?? "", /Review/)
  })
})

describe("finding 3: a run belongs to the wheel that started it", () => {
  const start = (m: Awaited<ReturnType<typeof load>>, via: "keyboard" | "pointer" = "keyboard") => {
    const r = fixtureRegistry(4)
    const { env, step } = open(m, r)
    const opened = step(m.radialClosed(), { type: "open", via }, env).state
    return { r, env, step, opened }
  }

  it("an outside press while a choice runs does not report a cancel", async () => {
    const m = await load()
    const { env, step, opened } = start(m)
    const running = step(opened, { type: "key", key: "1" }, env)
    assert.equal(running.effect?.type, "run")
    const out = step(running.state, { type: "outside" }, env)
    assert.deepEqual(out.effect, { type: "close", cancelled: false, focus: null }, "closed, but not reported cancelled")
    assert.equal(out.state.open, false)
    // …the same for Escape or the trigger, which are also not a verdict on work that is still running.
    assert.equal((step(running.state, { type: "cancel" }, env).effect as { cancelled: boolean }).cancelled, false)
    // Idle, they still cancel.
    assert.equal((step(opened, { type: "outside" }, env).effect as { cancelled: boolean }).cancelled, true)
  })

  for (const outcome of ["done", "rejected", "cancelled"] as const) {
    it(`a late ${outcome} after the wheel was closed and reopened leaves the new wheel alone`, async () => {
      const m = await load()
      const { env, step, opened } = start(m)
      const running = step(opened, { type: "key", key: "1" }, env)
      const run = running.effect as { epoch: number }
      const closed = step(running.state, { type: "outside" }, env).state
      const reopened = step(closed, { type: "open", via: "pointer" }, env).state
      const late = step(
        reopened,
        { type: "settled", epoch: run.epoch, outcome, reason: outcome === "rejected" ? "It failed." : undefined },
        env,
      )
      assert.deepEqual(late.state, reopened, "the new wheel is untouched: still open, not busy, no notice")
      assert.notEqual(late.effect?.type, "close", "…not closed")
      assert.equal(late.effect?.type, "late", "the run's own outcome is still reported, once")
      assert.equal((late.effect as { outcome: string }).outcome, outcome)
      assert.notEqual((reopened as { epoch: number }).epoch, run.epoch, "a new open is a new generation")
    })
  }

  it("a late settle with no wheel open closes nothing and takes no focus", async () => {
    const m = await load()
    const { env, step, opened } = start(m)
    const running = step(opened, { type: "key", key: "1" }, env)
    const closed = step(running.state, { type: "outside" }, env).state
    const late = step(
      closed,
      { type: "settled", epoch: (running.effect as { epoch: number }).epoch, outcome: "done" },
      env,
    )
    assert.equal(late.state.open, false)
    assert.equal(late.effect?.type, "late")
  })

  it("the wheel's own settle still closes it (done) or cancels it (cancelled), and shows a refusal", async () => {
    const m = await load()
    const { env, step, opened } = start(m)
    const running = step(opened, { type: "key", key: "1" }, env)
    const epoch = (running.effect as { epoch: number }).epoch
    assert.deepEqual(step(running.state, { type: "settled", epoch, outcome: "done" }, env).effect, {
      type: "close",
      cancelled: false,
      focus: "trigger",
    })
    assert.deepEqual(step(running.state, { type: "settled", epoch, outcome: "cancelled" }, env).effect, {
      type: "close",
      cancelled: true,
      focus: "trigger",
    })
    const refused = step(running.state, { type: "settled", epoch, outcome: "rejected", reason: "No." }, env)
    assert.equal(refused.state.open, true)
    assert.equal(refused.state.busy, false)
    assert.equal(refused.state.notice, "No.")
  })

  // The wheel as the page drives it: effects performed, each run completing once.
  function driven(m: Awaited<ReturnType<typeof load>>, r: ReturnType<typeof registry>) {
    const log = { receipts: 0, cancels: 0, rejects: [] as string[], closes: [] as unknown[], late: 0 }
    let state = m.radialClosed()
    let layout = m.radialLayout(r.actions(SELECTION), 4)
    let gate = m.radialGate()
    const pending: Promise<unknown>[] = []
    const env = {
      count: 4 as const,
      slotsFor: (path: readonly string[], children?: unknown) =>
        m.radialSlots({ actions: r.actions(SELECTION), obj: SELECTION, count: 4, layout, path, children } as never),
    }
    const dispatch = (event: Parameters<typeof m.radialStep>[1]) => {
      if (event.type === "open") {
        layout = m.radialLayout(r.actions(SELECTION), 4)
        gate = m.radialGate()
      }
      const step = m.radialStep(state, event, env)
      state = step.state
      const e = step.effect
      if (e?.type === "close") {
        log.closes.push(e)
        if (e.cancelled) log.cancels++
      } else if (e?.type === "late") {
        log.late++
        if (e.outcome === "cancelled") log.cancels++
        if (e.outcome === "rejected") log.rejects.push(e.reason ?? "")
      } else if (e?.type === "run") {
        pending.push(
          m.performRadialRun(e, { actions: () => r.actions(SELECTION), obj: SELECTION, ctx, gate }).then((done) => {
            if (!done) return
            if (done.receipt) log.receipts++
            dispatch(done.event)
          }),
        )
      }
    }
    return { dispatch, log, state: () => state, settle: () => Promise.all(pending) }
  }

  const deferred = () => {
    let resolve!: () => void
    let reject!: (e: Error) => void
    const promise = new Promise<void>((res, rej) => {
      resolve = res
      reject = rej
    })
    return { promise, resolve, reject }
  }

  it("late resolve: outside, reopen, resolve the old run: one receipt, the new wheel is left open", async () => {
    const m = await load()
    const r = registry()
    const slow = deferred()
    r.register({ id: "fx.slow", label: "Slow", run: () => slow.promise })
    r.register({ id: "fx.open", label: "Open", run: () => {} })
    const w = driven(m, r)
    w.dispatch({ type: "open", via: "keyboard" })
    w.dispatch({ type: "key", key: "1" }) // starts the slow run
    w.dispatch({ type: "outside" }) // the owner clicks away: the work is still running
    assert.equal(w.log.cancels, 0, "not reported cancelled")
    w.dispatch({ type: "open", via: "keyboard" })
    const before = w.state()
    slow.resolve()
    await w.settle()
    assert.deepEqual(w.state(), before, "the new wheel did not move")
    assert.equal(w.state().open, true)
    assert.equal(w.log.closes.length, 1, "only the owner's own close; the late settle closed nothing")
    assert.equal(w.log.receipts, 1, "the run reported once")
    assert.equal(w.log.cancels + w.log.rejects.length, 0, "…and as a receipt, not also as a cancel or refusal")
  })

  it("late reject: the old run's failure is its own, once, and does not touch the new wheel", async () => {
    const m = await load()
    const r = registry()
    const slow = deferred()
    r.register({ id: "fx.slow", label: "Slow", run: () => slow.promise })
    r.register({ id: "fx.open", label: "Open", run: () => {} })
    const w = driven(m, r)
    w.dispatch({ type: "open", via: "keyboard" })
    w.dispatch({ type: "key", key: "1" })
    w.dispatch({ type: "outside" })
    w.dispatch({ type: "open", via: "keyboard" })
    const before = w.state()
    slow.reject(new Error("The service said no."))
    await w.settle()
    assert.deepEqual(w.state(), before, "no notice, not busy, not closed on the new wheel")
    assert.equal(w.log.closes.length, 1)
    assert.equal(w.log.receipts, 0)
    assert.deepEqual(w.log.rejects, ["The service said no."], "reported once")
    assert.equal(w.log.cancels, 0)
  })

  it("late cancel of a real Send reports one cancel, after the owner answers", async () => {
    const m = await load()
    const a = target("a")
    const off = registerSendTargets(() => [a.t])
    try {
      const layout = m.radialLayout(realSend(), 4)
      const env = {
        count: 4 as const,
        slotsFor: (path: readonly string[], children?: unknown) =>
          m.radialSlots({ actions: realSend(), obj: SELECTION, count: 4, layout, path, children } as never),
      }
      let state = m.radialStep(m.radialClosed(), { type: "open", via: "keyboard" }, env).state
      state = m.radialStep(state, { type: "key", key: "1" }, env).state // into Send to…
      const running = m.radialStep(state, { type: "key", key: "1" }, env)
      assert.equal(running.effect?.type, "run")
      const done = m.performRadialRun(running.effect as never, {
        actions: () => realSend(),
        obj: SELECTION,
        ctx,
        gate: m.radialGate(),
      })
      await tick()
      await tick()
      const closed = m.radialStep(running.state, { type: "outside" }, env) // clicking in the dialog
      assert.equal((closed.effect as { cancelled: boolean }).cancelled, false, "not a cancel yet: still asking")
      getSendRequest()?.answer(false)
      const result = await done
      assert.equal(result?.receipt, undefined)
      const late = m.radialStep(closed.state, result?.event as never, env)
      assert.equal(late.effect?.type, "late")
      assert.equal((late.effect as { outcome: string }).outcome, "cancelled", "one cancel, now that it is known")
    } finally {
      getSendRequest()?.answer(false)
      off()
    }
  })
})
