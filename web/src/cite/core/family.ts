// A reference's kind family: the one colour the page gives a chip, a card's tile and a media
// caption, by what the reference is. Six families, each a palette role (--kind-<family>); a
// palette that states none keeps every reference neutral. A kind may state its own family; the
// rest (most come from the server, with no page definition) are placed by their id here.
import type { RefKind } from "./types.ts"

export type RefFamily = "ref" | "task" | "forge" | "file" | "knowledge" | "agent"

export const REF_FAMILIES: readonly RefFamily[] = ["ref", "task", "forge", "file", "knowledge", "agent"]

/** Kind ids (exact, or a "<system>." prefix) by family. Checked in order; the first match wins. */
const BY_ID: ReadonlyArray<readonly [RefFamily, readonly string[]]> = [
  ["forge", ["forge.", "github.", "git."]],
  ["task", ["torque.", "ops.", "tracker.", "align.", "design.job", "work.", "workflows."]],
  [
    "knowledge",
    ["tesseract", "tesseract.", "registry.", "caster.", "notes.", "drafts.", "memory", "reader.", "topics."],
  ],
  ["agent", ["tether.", "agent", "agent.", "mail.", "message", "channel", "channels.", "chat.", "session", "launch."]],
  ["file", ["path", "path.", "files.", "fragments.", "frag.", "media", "media.", "image", "video", "audio"]],
]

/** The family of a kind: its own, when its definition states one; else by its id; else "ref". */
export function familyOf(kind: string, def?: Pick<RefKind, "family">): RefFamily {
  if (def?.family) return def.family
  for (const [family, ids] of BY_ID) {
    for (const id of ids) {
      if (id.endsWith(".") ? kind.startsWith(id) : kind === id) return family
    }
  }
  return "ref"
}
