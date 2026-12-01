// The machines files are cited on, as the Cite config file names them (machines), with this one
// from the setting surface.this_machine: the same reading as module.ParseMachines on the
// server, so the page and the server agree on which machine a reference names.

export const MACHINE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,62}$/

export interface Machines {
  /** This app's machine, by its canonical name; "" when the settings do not say. */
  this: string
  /** The canonical name of a name or alias (case does not matter), or undefined when unknown. */
  lookup(name: string): string | undefined
}

/** A spec lists machines, separated by commas, semicolons or new lines: `name` or `name=alias|alias`. */
export function parseMachines(spec = "", thisMachine = ""): Machines {
  const claimed = new Map<string, string>()
  const dup = new Set<string>()
  const add = (key: string, canon: string) => {
    const k = key.toLowerCase()
    const prior = claimed.get(k)
    if (prior !== undefined && prior !== canon) dup.add(k)
    else claimed.set(k, canon)
  }
  for (const entry of spec.split(/[,;\n]/)) {
    const [rawName, aliases = ""] = entry.split("=", 2)
    const name = rawName.trim()
    if (!MACHINE_NAME.test(name)) continue
    add(name, name)
    for (const a of aliases.split("|").map((s) => s.trim())) if (MACHINE_NAME.test(a)) add(a, name)
  }
  for (const k of dup) claimed.delete(k)
  let self = ""
  const t = thisMachine.trim()
  if (MACHINE_NAME.test(t)) {
    self = claimed.get(t.toLowerCase()) ?? t
    claimed.set(t.toLowerCase(), self)
  }
  return { this: self, lookup: (name) => claimed.get(name.trim().toLowerCase()) }
}
