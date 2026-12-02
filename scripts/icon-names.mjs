// Existing source-name validation shared by core and collection integration consumers.
import { readdirSync, readFileSync, statSync } from "node:fs"
import { createRequire } from "node:module"
import { join } from "node:path"
const icons = createRequire(import.meta.url)("lucide-react").icons
const pascal = (n) =>
  n
    .split("-")
    .map((p) => p.charAt(0).toUpperCase() + p.slice(1))
    .join("")

function sources(dir, out = []) {
  for (const e of readdirSync(dir)) {
    if (e === "node_modules" || e === "dist" || e === "generated") continue
    const p = join(dir, e)
    if (statSync(p).isDirectory()) sources(p, out)
    else if (/\.tsx?$/.test(e)) out.push(p)
  }
  return out
}


export function missingIcons(root, directories) {
  const missing = []
  for (const dir of directories) {
    for (const file of sources(join(root, dir))) {
      const text = readFileSync(file, "utf8")
      for (const m of text.matchAll(/<Icon\s+name=(?:"([a-z0-9-]+)"|\{([^}]*)\})/g)) {
        // In an expression, the names are the branches and fallbacks (after ? : ?? ||), not
        // the strings a condition compares with.
        const names = m[1] ? [m[1]] : [...(m[2] ?? "").matchAll(/(?:\?\??|:|\|\|)\s*"([a-z0-9-]+)"/g)].map((x) => x[1])
        for (const n of names) {
          if (!icons[pascal(n)]) missing.push(`${file.slice(root.length)}: ${n}`)
        }
      }
    }
  }
  return missing
}
