import * as React from "react"
import { cn } from "cn"

/**
 * SegmentedMeter (registry-requests; used by 06-operations-board Checks and 05-usage-overview):
 * Thin horizontal segmented progress strip: filled steps in foreground (or state tone), optional
 * hatched steps for expiring/at-risk capacity, remaining steps in --border-raised.
 */

export type SegmentedMeterTone = "neutral" | "success" | "warning" | "attention" | "destructive"

const filledToneClass: Record<SegmentedMeterTone, string> = {
  neutral: "bg-foreground",
  success: "bg-success",
  warning: "bg-warning",
  attention: "bg-attention",
  destructive: "bg-destructive",
}

function SegmentedMeter({
  done,
  total,
  hatched = 0,
  tone = "neutral",
  label,
  className,
  ...props
}: React.ComponentProps<"div"> & {
  done: number
  total: number
  /** Optional count of trailing segments rendered as at-risk/hatched (e.g. capacity about to reset). */
  hatched?: number
  tone?: SegmentedMeterTone
  label?: string
}) {
  const safeTotal = Math.max(0, Math.min(24, Math.floor(total)))
  const safeDone = Math.max(0, Math.min(safeTotal, Math.floor(done)))
  const safeHatched = Math.max(0, Math.min(safeTotal - safeDone, Math.floor(hatched)))

  if (safeTotal === 0) return null

  return (
    <div
      role="progressbar"
      aria-label={label ?? `${safeDone} of ${safeTotal}`}
      aria-valuemin={0}
      aria-valuemax={safeTotal}
      aria-valuenow={safeDone}
      data-slot="segmented-meter"
      data-tone={tone}
      className={cn("flex w-full items-center gap-1", className)}
      {...props}
    >
      {Array.from({ length: safeTotal }, (_, idx) => {
        const isFilled = idx < safeDone
        const isHatched = !isFilled && idx < safeDone + safeHatched
        return (
          <span
            key={idx}
            aria-hidden="true"
            data-state={isFilled ? "done" : isHatched ? "hatched" : "open"}
            className={cn(
              "h-0.5 flex-1 rounded-full transition-colors",
              isFilled
                ? filledToneClass[tone]
                : isHatched
                  ? "bg-warning/50"
                  : "bg-border-raised",
            )}
          />
        )
      })}
    </div>
  )
}

export { SegmentedMeter }
