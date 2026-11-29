"use client"

import { Progress as ProgressPrimitive } from "@base-ui/react/progress"
import { createContext, useContext } from "react"
import type { BadgeTone } from "@/components/ui/badge"
import { cn } from "cn"

const ProgressStyle = createContext<{ tone: BadgeTone; density: "default" | "compact" }>({ tone: "neutral", density: "default" })
const tones: Record<BadgeTone, string> = { neutral: "bg-primary", success: "bg-success", warning: "bg-warning", info: "bg-info", attention: "bg-attention", destructive: "bg-destructive" }

function Progress({
  className,
  children,
  value,
  tone = "neutral",
  density = "default",
  ...props
}: ProgressPrimitive.Root.Props & { tone?: BadgeTone; density?: "default" | "compact" }) {
  return (
    <ProgressStyle.Provider value={{ tone, density }}>
    <ProgressPrimitive.Root
      value={value}
      data-slot="progress"
      className={cn("flex flex-wrap gap-3", className)}
      {...props}
    >
      {children}
      <ProgressTrack>
        <ProgressIndicator />
      </ProgressTrack>
    </ProgressPrimitive.Root>
    </ProgressStyle.Provider>
  )
}

function ProgressTrack({ className, ...props }: ProgressPrimitive.Track.Props) {
  const { density } = useContext(ProgressStyle)
  return (
    <ProgressPrimitive.Track
      className={cn(
        "relative flex w-full items-center overflow-x-hidden rounded-full bg-muted",
        density === "compact" ? "h-1" : "h-1.5",
        className
      )}
      data-slot="progress-track"
      {...props}
    />
  )
}

function ProgressIndicator({
  className,
  ...props
}: ProgressPrimitive.Indicator.Props) {
  const { tone } = useContext(ProgressStyle)
  return (
    <ProgressPrimitive.Indicator
      data-slot="progress-indicator"
      className={cn("h-full transition-all", tones[tone], className)}
      {...props}
    />
  )
}

function ProgressLabel({ className, ...props }: ProgressPrimitive.Label.Props) {
  return (
    <ProgressPrimitive.Label
      className={cn("type-chrome", className)}
      data-slot="progress-label"
      {...props}
    />
  )
}

function ProgressValue({ className, ...props }: ProgressPrimitive.Value.Props) {
  return (
    <ProgressPrimitive.Value
      className={cn(
        "ml-auto type-meta text-muted-foreground tabular-nums",
        className
      )}
      data-slot="progress-value"
      {...props}
    />
  )
}

export {
  Progress,
  ProgressTrack,
  ProgressIndicator,
  ProgressLabel,
  ProgressValue,
}
