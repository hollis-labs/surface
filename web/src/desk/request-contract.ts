/** Informational cards never ask for an answer; the registry renderer owns all card answers. */
export function isRequestCard(card: { kind: string }): boolean {
  return !["info", "error", "progress", "plan"].includes(card.kind)
}

/** The owning Align store accepts these terminal states, not UI action verbs. */
export type AlignDecision = "approved" | "changes_requested" | "parked"
