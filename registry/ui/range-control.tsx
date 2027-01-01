"use client"

import { useId } from "react"
import { Label } from "@/components/ui/label"

/** Native range semantics, including keyboard stepping, bounds and touch input. */
export function RangeControl({
  label,
  min,
  max,
  step = 1,
  value,
  onValueChange,
  format = String,
  disabled,
}: {
  label: string
  min: number
  max: number
  step?: number
  value: number
  onValueChange: (value: number) => void
  format?: (value: number) => string
  disabled?: boolean
}) {
  const id = useId()
  const display = format(value)
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2">
        <Label htmlFor={id}>{label}</Label>
        <output htmlFor={id} className="type-meta tabular-nums text-muted-foreground">
          {display}
        </output>
      </div>
      <input
        className="h-7 min-w-0 w-full cursor-pointer rounded-sm accent-primary focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-default disabled:opacity-50"
        type="range"
        id={id}
        min={min}
        max={max}
        step={step}
        value={value}
        aria-valuetext={display}
        disabled={disabled}
        onChange={(e) => onValueChange(e.currentTarget.valueAsNumber)}
      />
    </div>
  )
}
