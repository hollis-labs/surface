/**
 * The bar's attention indicator (docs/attention.md): quiet gray bell when idle, highlighted with
 * color when items wait for the owner — no count badge. A click (or cmd+.) jumps to the first
 * waiting item, or opens Requests when nothing is waiting.
 */
import { useAttention } from "./attention"
import { BarButton } from "./BarButton"
import { jumpTo, type UI } from "./commands"
import { desk } from "./store"

const words: Record<string, string> = { needs_you: "need you", failed: "failed", unseen: "not seen yet" }

export function AttentionBadge({ ui }: { ui: UI }) {
  const a = useAttention()
  const total = a.items.length
  const needs = a.counts.needs_you ?? a.items.filter((i) => i.state === "needs_you").length
  const byState: Record<string, number> = {}
  for (const i of a.items) byState[i.state] = (byState[i.state] ?? 0) + 1
  const summary = Object.entries(byState)
    .map(([state, n]) => `${n} ${words[state] ?? state}`)
    .join(" · ")
  const first = a.items[0]
  const label = total === 0 ? "Notifications" : `${total} waiting: ${summary}. Jump to the first.`
  const tip = total === 0 ? "Notifications" : `${summary}${first ? ` · ${first.title ?? first.subject ?? ""}` : ""}`
  return (
    <BarButton
      icon={needs > 0 ? "bell-ring" : "bell"}
      tone={needs > 0 ? "attention" : total > 0 ? "info" : "default"}
      label={label}
      tip={tip}
      keys={total > 0 ? "⌘." : undefined}
      onClick={() => {
        if (first) void jumpTo(first, ui)
        else void desk.open("surface.requests")
      }}
    />
  )
}
