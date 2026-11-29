import { useRef, type ReactNode } from "react"
import { UploadIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"

export interface DropZoneProps {
  state: "idle" | "dragging" | "accepted" | "rejected" | "busy"
  label: string
  description?: string
  disabled?: boolean
  children?: ReactNode
  onFiles?: (files: File[]) => void
}
export function DropZone({ state, label, description, disabled, children, onFiles }: DropZoneProps) {
  const input = useRef<HTMLInputElement>(null)
  const blocked = disabled || state === "busy"
  return <div data-slot="drop-zone" data-state={state} aria-label={label} aria-busy={state === "busy" || undefined} role="region"
    className="flex min-w-0 flex-col items-center gap-2 rounded-md border border-dashed border-border bg-muted/20 p-3 type-body data-[state=dragging]:border-primary data-[state=accepted]:border-success data-[state=rejected]:border-destructive"
    onDragOver={event => { if (!blocked) event.preventDefault() }}
    onDrop={event => { event.preventDefault(); if (!blocked) onFiles?.(Array.from(event.dataTransfer.files)) }}>
    <input ref={input} type="file" multiple hidden disabled={blocked} onChange={event => { onFiles?.(Array.from(event.target.files ?? [])); event.target.value = "" }} />
    <Button variant="outline" disabled={blocked} onClick={() => input.current?.click()}>{state === "busy" ? <Spinner /> : <UploadIcon />}{label}</Button>
    {description && <p className="type-body text-muted-foreground">{description}</p>}{children}
  </div>
}
