import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"
import { PALETTES } from "../../../packages/theme/src/palettes.ts"
import { SPECIMENS, specimenById } from "./catalogue.ts"

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8")
const ids = SPECIMENS.map((s) => s.id)
// The tabs, as Gallery.tsx lists them (the rendered audit reads them the same way).
const SECTIONS = [...read("./Gallery.tsx").matchAll(/\{ id: "([^"]+)", title: /g)].map((m) => m[1])
const ITEMS = new Set(
  (JSON.parse(read("../../../registry/registry.json")) as { items: { name: string }[] }).items.map((i) => i.name),
)

test("every specimen id is unique", () => {
  const twice = ids.filter((id, i) => ids.indexOf(id) !== i)
  assert.deepEqual(twice, [])
})

test("ids are <section>/<name> under a gallery tab, in lower case with hyphens", () => {
  assert.ok(SECTIONS.length > 0, "Gallery.tsx lists its tabs")
  for (const s of SPECIMENS) {
    assert.match(s.id, /^[a-z0-9-]+\/[a-z0-9]+(?:-[a-z0-9]+)*$/, s.id)
    assert.equal(s.section, s.id.split("/")[0], s.id)
    assert.ok(SECTIONS.includes(s.section), `${s.id}: no tab "${s.section}"`)
    assert.ok(s.title.trim().length > 0, `${s.id}: a title`)
  }
})

test("a specimen's item is a registry item", () => {
  for (const s of SPECIMENS) if (s.item) assert.ok(ITEMS.has(s.item), `${s.id}: no registry item "${s.item}"`)
})

test("the Theme tab has one specimen per shipped palette", () => {
  const listed = ids.filter((id) => /^theme\/palette-/.test(id) && id !== "theme/palette-in-use").sort()
  assert.deepEqual(listed, PALETTES.map((p) => `theme/palette-${p.id}`).sort())
})

// Tools keep these addresses (a workbench's saved specimens, links into the gallery): an id is not
// renamed or removed by accident. When one is on purpose, update specimen-ids.json and say so in the
// changelog; a new specimen is added to it.
test("ids are stable: the catalogue is exactly specimen-ids.json", () => {
  const published: string[] = JSON.parse(read("./specimen-ids.json"))
  assert.deepEqual(
    ids.filter((id) => !published.includes(id)),
    [],
    "new ids: add them to web/src/gallery/specimen-ids.json",
  )
  assert.deepEqual(
    published.filter((id) => !ids.includes(id)),
    [],
    "ids gone or renamed: a tool may address them; if deliberate, update specimen-ids.json and the changelog",
  )
})

test("specimenById finds an entry and nothing else", () => {
  assert.equal(specimenById("controls/button-default")?.item, "button")
  assert.equal(specimenById("controls/nothing"), undefined)
})
