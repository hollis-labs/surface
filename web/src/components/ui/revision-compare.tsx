"use client"
import { useState } from "react"
import { RangeControl } from "@/components/ui/range-control"

export interface RevisionImage {
  source: string
  label: string
  revision: string
}

/** Sources must use the same canvas. Keep pins in normalized image coordinates. */
export function RevisionCompare({
  before,
  after,
  marks = [],
}: {
  before: RevisionImage
  after: RevisionImage
  marks?: readonly { id: string; revision: string; x: number; y: number; body: string }[]
}) {
  const [split, setSplit] = useState(50)
  function layer(image: RevisionImage, top: boolean) {
    return (
      <div
        className={top ? "absolute inset-0" : "relative"}
        style={top ? { clipPath: "inset(0 " + (100 - split) + "% 0 0)" } : undefined}
      >
        <img src={image.source} alt={image.label} className={top ? "size-full" : "w-full"} />
        {marks
          .filter((m) => m.revision === image.revision)
          .map((m) => (
            <span
              key={m.id}
              title={m.body}
              style={{ left: m.x * 100 + "%", top: m.y * 100 + "%" }}
              className="absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-background bg-primary ring-1 ring-foreground"
            >
              <span className="sr-only">{m.body}</span>
            </span>
          ))}
      </div>
    )
  }
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="relative overflow-hidden rounded-md border">
        {layer(after, false)}
        {layer(before, true)}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 w-px bg-foreground"
          style={{ left: split + "%" }}
        />
      </div>
      <RangeControl
        label={before.label + " / " + after.label}
        min={0}
        max={100}
        value={split}
        onValueChange={setSplit}
        format={(v) => v + "% / " + (100 - v) + "%"}
      />
    </div>
  )
}
