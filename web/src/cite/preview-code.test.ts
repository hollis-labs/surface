import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { previewCode } from "./preview-code.ts"

const lines = (from: number, n: number) => Array.from({ length: n }, (_, i) => `line ${from + i}`)

describe("previewCode", () => {
  it("numbers the lines and marks the cited ones", () => {
    assert.equal(
      previewCode({ kind: "text", lines: lines(8, 5), start: 8, markStart: 10, markEnd: 11 }),
      ["  9  line 9", "▌10  line 10", "▌11  line 11", " 12  line 12"].join("\n"),
    )
  })
  it("says what is not shown", () => {
    assert.match(previewCode({ kind: "text", lines: lines(1, 3), start: 1, total: 40 }), /… 37 more lines$/)
    assert.match(previewCode({ kind: "text", lines: lines(1, 20), start: 1, truncated: true }, 4), / {2}…$/)
  })
})
