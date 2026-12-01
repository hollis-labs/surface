import type { RefRegistry } from "./registry.ts"
import type { PreviewCard, RefIdentity, RefState } from "./types.ts"

/**
 * The hovercard descriptor for a reference in any state. Loading and
 * not-found cards still carry the kind, id and open target, so the card is
 * useful before (or without) the backend.
 */
export function buildPreviewCard(registry: RefRegistry, ref: RefIdentity, state: RefState): PreviewCard {
  const kind = registry.get(ref.kind)
  const base = {
    kind: ref.kind,
    kindLabel: kind?.label ?? ref.kind,
    icon: kind?.icon ?? "link",
    canonical: ref.canonical,
    fields: [] as PreviewCard["fields"],
    open: kind ? kind.open(ref) : ({ type: "none" } as const),
    ...(kind?.openLabel ? { openLabel: kind.openLabel } : {}),
  }
  const title = kind?.chipLabel?.(ref, ref.canonical) ?? ref.canonical
  switch (state.status) {
    case "found":
      return {
        ...base,
        phase: "ready",
        title: state.entity.title,
        subtitle: state.entity.subtitle,
        description: state.entity.description,
        status: state.entity.status,
        fields: state.entity.fields ?? [],
        updatedAt: state.entity.updatedAt,
      }
    case "loading":
      return state.stale
        ? {
            ...base,
            phase: "loading",
            title: state.stale.title,
            subtitle: state.stale.subtitle,
            status: state.stale.status,
            fields: state.stale.fields ?? [],
          }
        : { ...base, phase: "loading", title }
    case "not-found":
      return { ...base, phase: "not-found", title, subtitle: `${base.kindLabel} not found` }
    case "unavailable":
      return {
        ...base,
        phase: "unavailable",
        title: state.entity.title || title,
        fields: state.entity.fields ?? [],
        unavailable: { reason: state.reason, message: state.message },
      }
    case "error":
      return {
        ...base,
        phase: "error",
        title: state.stale?.title ?? title,
        error: state.message,
        fields: state.stale?.fields ?? [],
      }
    case "unsupported":
      return { ...base, phase: "unresolved", title }
    default:
      return { ...base, phase: "loading", title }
  }
}

const UNAVAILABLE_TITLES: Record<string, string> = {
  unsupported: "No preview for this form",
  outside: "Outside what this app may read",
  refused: "Not shown: looks like a credential",
  unreadable: "Could not be read",
  unreachable: "Could not be reached",
}

/** A reference that cannot be shown, said as a card's title, by why. */
export const unavailableTitle = (reason?: string): string => UNAVAILABLE_TITLES[reason ?? ""] ?? "Not shown"
