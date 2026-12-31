/**
 * The built-in "Send to…" Object Action: one entry per target any module offers, each sent only
 * after the owner confirms (./send-targets.ts). Kept apart from objectActions.ts, which draws on the
 * page and the desk, so the real action and its real confirmation are tested on their own
 * (web/src/desk/send-action.test.ts). Types are Object Actions' own; this file imports only those.
 */
import type { ObjectActionDef, ObjectActionOutcome, ObjectRef } from "./objectActions"
import { type SendTarget, sendConfirmedOutcome, sendDestinationsFor, sendDestinationWithdrawn } from "./send-targets.ts"

/**
 * Wait until a menu that started this has closed and handed focus back (at most ~300ms), so the
 * confirmation opens after it and its Cancel keeps the focus.
 */
async function afterMenuCloses(): Promise<void> {
  if (typeof document === "undefined") return
  for (let i = 0; i < 20 && document.activeElement?.closest('[role="menu"]'); i++) {
    await new Promise((r) => setTimeout(r, 15))
  }
  await new Promise((r) => requestAnimationFrame(() => r(undefined)))
}

/** Send `obj` to `target` once the owner confirms, after a menu that started it has closed. */
export async function sendAfterMenuOutcome(
  obj: ObjectRef,
  target: SendTarget,
  ref: string,
  notify: (message: string) => void,
): Promise<ObjectActionOutcome> {
  await afterMenuCloses()
  return sendConfirmedOutcome(obj, target, ref, notify)
}

/**
 * A destination's alias: its target id plus a token for the very `SendTarget` object offered. A place is
 * found again after its provider was withdrawn and registered anew only if the new registration offers
 * that same target object (a provider that keeps its targets stable across registrations). A different
 * object with the same id and label (another workspace's "Inbox", say) is never continuity: its place
 * stays disabled and it can be chosen only after the submenu is reopened.
 */
const aliases = new WeakMap<SendTarget, string>()
let nextAlias = 0
function targetAlias(target: SendTarget): string {
  let token = aliases.get(target)
  if (token === undefined) {
    token = String(++nextAlias)
    aliases.set(target, token)
  }
  return JSON.stringify([target.id, token])
}

/**
 * "Send to…": one entry per target any module offers for the object; absent when there are none.
 * An entry's `identity` is its provider plus its target id, so two providers that both offer one id
 * stay two destinations: a place that was one of them is never run as the other. Where one provider
 * offers an id, the entry's `id` is `send-to.<target id>` (as before) and its `alias` names the exact
 * target object (see targetAlias), used only once the provider has been withdrawn. Where two offer one
 * id, the `id` carries the provider's registration, there is no alias, and only that exact provider is
 * the place.
 */
export function sendToAction(obj: ObjectRef, formatRef: (obj: ObjectRef) => string): ObjectActionDef[] {
  const destinations = sendDestinationsFor(obj)
  if (!destinations.length) return []
  const offered = new Map<string, number>()
  for (const d of destinations) offered.set(d.target.id, (offered.get(d.target.id) ?? 0) + 1)
  return [
    {
      id: "builtin.send-to-target",
      label: "Send to…",
      icon: "send",
      group: "send",
      order: 5,
      destinationWithdrawn: sendDestinationWithdrawn,
      children: destinations.map(({ identity, target: t }) => ({
        id: offered.get(t.id) === 1 ? `send-to.${t.id}` : `send-to.${identity}`,
        identity,
        alias: offered.get(t.id) === 1 ? targetAlias(t) : undefined,
        label: t.label,
        icon: t.icon ?? "bot",
        // Answers once the owner has answered and the send has ended: done, cancelled or failed.
        run: (o, ctx) => sendAfterMenuOutcome(o, t, formatRef(o), ctx.notify),
      })),
    },
  ]
}
