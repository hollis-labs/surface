/**
 * Send to…: where a reference can be sent (an agent, a session, a new session), offered by
 * modules, and the rule that every send waits for the owner's confirmation. Framework-free (the
 * page's hook and dialog are in objectActions.ts and desk/ObjectActionsMenu.tsx), so the rule is
 * tested on its own.
 */
import type { ObjectActionOutcome, ObjectRef } from "./objectActions"

/** Somewhere a reference can be sent. A module supplies its targets; Surface asks before each send. */
export interface SendTarget {
  /**
   * Unique among the provider's targets. Two providers may offer the same id: a destination is told
   * apart by its provider and this id together (`SendDestination.identity`), never by its position.
   */
  id: string
  /** What the target is called in the menu and the confirmation ("homebrew · VTT track"). */
  label: string
  /** Where it is, shown in the confirmation (a host, a connection). */
  detail?: string
  icon?: string
  /** Sends the object. Called only after the owner confirms. */
  send: (obj: ObjectRef) => Promise<void>
}

/** A module's targets for an object (none: it offers nothing for that object). */
export type SendTargetProvider = (obj: ObjectRef) => readonly SendTarget[]

const providers = new Map<SendTargetProvider, number>()
let registrations = 0
const changeListeners = new Set<() => void>()
let targetsVersion = 0
const changed = () => {
  targetsVersion++
  for (const fn of changeListeners) fn()
}

/** Bumps whenever a provider comes or goes: a snapshot for useSyncExternalStore. */
export const getSendTargetsVersion = (): number => targetsVersion

/** Be told when the offered targets may have changed (a provider came or went). */
export function onSendTargetsChange(fn: () => void): () => void {
  changeListeners.add(fn)
  return () => changeListeners.delete(fn)
}

/** Offer send targets. Returns an unregister callback. */
export function registerSendTargets(provider: SendTargetProvider): () => void {
  // Each registration is its own: registering the same provider twice needs two removals.
  const registered: SendTargetProvider = (obj) => provider(obj)
  providers.set(registered, ++registrations)
  changed()
  return () => {
    if (providers.delete(registered)) changed()
  }
}

/** A target as one registration offers it: `identity` names the provider and the target, and is stable while it is offered. */
export interface SendDestination {
  /** `<registration>:<target id>`. Differs for two providers that both offer one id; never a list position. */
  identity: string
  /** Continuity of the original target, independent of its registration-bound send callback. */
  alias: string
  target: SendTarget
}

/**
 * True when the registration an identity names has been withdrawn. A provider that is still
 * registered but offers nothing for the object now (not eligible) is not withdrawn.
 */
export function sendDestinationWithdrawn(identity: string): boolean {
  const registration = Number(identity.slice(0, identity.indexOf(":")))
  for (const r of providers.values()) if (r === registration) return false
  return true
}

/**
 * Every provider's targets for an object, in registration order, each with the identity of the
 * provider that offers it. A provider that throws offers none; a provider that repeats an id keeps
 * its first target for it (the id is unique among a provider's targets).
 */
export function sendDestinationsFor(obj: ObjectRef): SendDestination[] {
  const out: SendDestination[] = []
  for (const [p, registration] of providers) {
    try {
      const seen = new Set<string>()
      for (const target of p(obj)) {
        if (seen.has(target.id)) continue
        seen.add(target.id)
        // Confirmation can outlive a project switch. Bind the offered operation
        // to this registration, even if its replacement offers the same ID.
        const send = target.send.bind(target)
        out.push({
          identity: `${registration}:${target.id}`,
          alias: targetAlias(target),
          target: {
            ...target,
            async send(item) {
              if (providers.get(p) !== registration) throw new Error("Destination changed. Choose a destination again.")
              await send(item)
            },
          },
        })
      }
    } catch {
      // A broken provider must not hide the others.
    }
  }
  return out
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

/** Every provider's targets for an object, in registration order. A provider that throws offers none. */
export function sendTargetsFor(obj: ObjectRef): SendTarget[] {
  return sendDestinationsFor(obj).map((d) => d.target)
}

/** A send waiting for the owner: the confirmation dialog draws it and answers it. */
export interface SendRequest {
  obj: ObjectRef
  /** The object's reference as written, for the confirmation. */
  ref: string
  target: SendTarget
  answer: (send: boolean) => void
}

let active: SendRequest | null = null
const requestListeners = new Set<() => void>()
const setRequest = (req: SendRequest | null) => {
  active = req
  for (const fn of requestListeners) fn()
}

export const getSendRequest = (): SendRequest | null => active

export function subscribeSendRequest(fn: () => void): () => void {
  requestListeners.add(fn)
  return () => requestListeners.delete(fn)
}

/**
 * Ask the owner to confirm sending `obj` to `target`. Resolves true only when they choose Send;
 * Cancel, closing the dialog, or a second request replacing this one resolve false.
 */
export function confirmSend(obj: ObjectRef, target: SendTarget, ref: string): Promise<boolean> {
  active?.answer(false)
  return new Promise((resolve) => {
    let settled = false
    const answer = (send: boolean) => {
      if (settled) return
      settled = true
      if (active?.answer === answer) setRequest(null)
      resolve(send)
    }
    setRequest({ obj, ref, target, answer })
  })
}

/**
 * Send `obj` to `target` once the owner confirms, and say how it ended: `done` when it was sent,
 * `cancelled` when the owner declined (nothing was sent), `failed` when it was confirmed and the
 * target refused. Nothing is sent without the confirmation.
 */
export async function sendConfirmedOutcome(
  obj: ObjectRef,
  target: SendTarget,
  ref: string,
  notify: (message: string) => void = () => {},
): Promise<ObjectActionOutcome> {
  if (!(await confirmSend(obj, target, ref))) return { status: "cancelled" }
  try {
    await target.send(obj)
    notify(`Sent to ${target.label}`)
    return { status: "done" }
  } catch (err) {
    const reason = err instanceof Error ? err.message : `Could not send to ${target.label}`
    notify(reason)
    return { status: "failed", reason }
  }
}

/**
 * Send `obj` to `target` once the owner confirms: what a drop onto an agent does.
 * Nothing is sent without the confirmation. Resolves true when it was sent.
 */
export async function sendConfirmed(
  obj: ObjectRef,
  target: SendTarget,
  ref: string,
  notify: (message: string) => void = () => {},
): Promise<boolean> {
  return (await sendConfirmedOutcome(obj, target, ref, notify)).status === "done"
}
