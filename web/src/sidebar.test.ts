import assert from "node:assert/strict"
import { beforeEach, describe, it } from "node:test"
import { readSidebarPreference, writeSidebarPreference } from "./sdk/sidebar.ts"

class MemoryStorage {
  private map = new Map<string, string>()
  getItem(key: string) {
    return this.map.has(key) ? (this.map.get(key) ?? null) : null
  }
  setItem(key: string, value: string) {
    this.map.set(key, String(value))
  }
  clear() {
    this.map.clear()
  }
}

describe("sidebar persistence helpers", () => {
  const storage = new MemoryStorage()

  beforeEach(() => {
    storage.clear()
    Object.defineProperty(globalThis, "localStorage", {
      value: storage,
      configurable: true,
      writable: true,
    })
  })

  it("returns defaults when nothing is stored", () => {
    assert.deepEqual(readSidebarPreference("notes", { open: true, sizePx: 256 }), {
      open: true,
      sizePx: 256,
    })
  })

  it("round-trips open state and width per view id", () => {
    writeSidebarPreference("notes", { open: false, sizePx: 220 })
    writeSidebarPreference("files", { open: true, sizePx: 300 })

    assert.deepEqual(readSidebarPreference("notes", { open: true }), { open: false, sizePx: 220 })
    assert.deepEqual(readSidebarPreference("files", { open: false }), { open: true, sizePx: 300 })
  })

  it("falls back cleanly on corrupt or non-positive values", () => {
    storage.setItem("surface.sidebar.badjson", "{not-json")
    assert.deepEqual(readSidebarPreference("badjson", { open: true, sizePx: 240 }), {
      open: true,
      sizePx: 240,
    })

    storage.setItem("surface.sidebar.badwidth", JSON.stringify({ open: false, sizePx: -12 }))
    assert.deepEqual(readSidebarPreference("badwidth", { open: true, sizePx: 240 }), {
      open: false,
      sizePx: 240,
    })
  })
})
