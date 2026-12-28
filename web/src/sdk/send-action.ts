/**
 * The built-in "Send to…" Object Action: one entry per target any module offers, each sent only
 * after the owner confirms (./send-targets.ts). Kept apart from objectActions.ts, which draws on the
 * page and the desk, so the real action and its real confirmation are tested on their own
 * (web/src/desk/send-action.test.ts). Types are Object Actions' own; this file imports only those.
 */
import type { ObjectActionDef, ObjectActionOutcome, ObjectRef } from "./objectActions"
import { type SendTarget, sendConfirmedOutcome, sendTargetsFor } from "./send-targets.ts"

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

/** "Send to…": one entry per target any module offers for the object; absent when there are none. */
export function sendToAction(obj: ObjectRef, formatRef: (obj: ObjectRef) => string): ObjectActionDef[] {
  const targets = sendTargetsFor(obj)
  if (!targets.length) return []
  return [
    {
      id: "builtin.send-to-target",
      label: "Send to…",
      icon: "send",
      group: "send",
      order: 5,
      children: targets.map((t) => ({
        id: `send-to.${t.id}`,
        label: t.label,
        icon: t.icon ?? "bot",
        // Answers once the owner has answered and the send has ended: done, cancelled or failed.
        run: (o, ctx) => sendAfterMenuOutcome(o, t, formatRef(o), ctx.notify),
      })),
    },
  ]
}
