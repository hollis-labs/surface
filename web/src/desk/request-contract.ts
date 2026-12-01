import type { RequestItem } from "../sdk/requests"

/** Informational cards never ask for an answer; the registry renderer owns all card answers. */
export function isRequestCard(card: { kind: string }): boolean {
  return !["info", "error", "progress", "plan"].includes(card.kind)
}

/** Which Gatecrasher approval a card is: the approvals module puts `gate` in every card it shows. */
export interface GateInfo {
  tier: string
  source: string
  kind: string
}

export function gateOf(card?: { payload?: Record<string, unknown> }): GateInfo | undefined {
  const g = card?.payload?.gate
  if (!g || typeof g !== "object") return undefined
  const r = g as Record<string, unknown>
  const s = (v: unknown) => (typeof v === "string" ? v : "")
  return { tier: s(r.tier), source: s(r.source), kind: s(r.kind) }
}

/** The filter on Gatecrasher approvals: "" for any. */
export interface GateFilter {
  tier: string
  source: string
  kind: string
}

export const anyGate: GateFilter = { tier: "", source: "", kind: "" }

/** The tiers, sources and kinds the Gatecrasher approvals among these cards have, sorted. */
export function gateFacets(
  cards: ({ payload?: Record<string, unknown> } | undefined)[],
): Record<keyof GateFilter, string[]> {
  const out = { tier: new Set<string>(), source: new Set<string>(), kind: new Set<string>() }
  for (const c of cards) {
    const g = gateOf(c)
    if (!g) continue
    if (g.tier) out.tier.add(g.tier)
    if (g.source) out.source.add(g.source)
    if (g.kind) out.kind.add(g.kind)
  }
  const order = ["low", "standard", "elevated", "critical"]
  const byTier = (a: string, b: string) =>
    (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99) || a.localeCompare(b)
  return { tier: [...out.tier].sort(byTier), source: [...out.source].sort(), kind: [...out.kind].sort() }
}

/** Whether a card passes the Gatecrasher filter. With any part set, only Gatecrasher approvals pass. */
export function matchesGate(card: { payload?: Record<string, unknown> } | undefined, f: GateFilter): boolean {
  if (!f.tier && !f.source && !f.kind) return true
  const g = gateOf(card)
  if (!g) return false
  return (!f.tier || g.tier === f.tier) && (!f.source || g.source === f.source) && (!f.kind || g.kind === f.kind)
}

/** A card Approve all never answers: a review batch (decided item by item) or a critical Gatecrasher approval. */
export function bulkExcluded(card?: { kind: string; payload?: Record<string, unknown> }): boolean {
  if (!card) return false
  return card.kind === "approvals.review" || gateOf(card)?.tier === "critical"
}

/** Bulk is explicit capability, then subject to the queue's existing approval exclusions. */
export function bulkApprovalAction(item: RequestItem & { card?: { kind: string; payload?: Record<string, unknown> } }) {
  if (item.done || item.category !== "approval" || item.held || !item.bulkAction || bulkExcluded(item.card))
    return undefined
  if (item.risk === "high" || item.risk === "critical" || item.card?.payload?.danger === true) return undefined
  const action = item.actions.find((action) => action.id === item.bulkAction)
  return action && !action.danger ? action : undefined
}
