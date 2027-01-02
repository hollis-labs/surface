import * as React from "react"
import { cn } from "cn"
import { CheckIcon, PencilIcon, XIcon } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Kbd } from "@/components/ui/kbd"
import { Textarea } from "@/components/ui/textarea"

/**
 * InlineEdit (docs/taste.md §12, "content not forms"; design-guide G19/G20):
 * Reads as plain text at rest; click or Enter/Space turns it into an inline Input or Textarea
 * with thin border focus. Enter saves (Cmd/Ctrl+Enter for multiline), Escape cancels.
 * Hover pencil hint also shows on keyboard focus and stays visible on touch/coarse pointers.
 */

export type InlineEditVariant = "heading" | "title" | "body" | "chrome" | "mono"

const restTypeClass: Record<InlineEditVariant, string> = {
  heading: "type-heading text-foreground",
  title: "type-title text-foreground",
  body: "type-body text-foreground",
  chrome: "type-chrome text-foreground",
  mono: "type-identifier type-chrome text-foreground",
}

function InlineEdit({
  value,
  onSave,
  label,
  placeholder = "Click to edit",
  variant = "body",
  multiline = false,
  disabled = false,
  heldPrevious,
  className,
}: {
  value: string
  onSave: (next: string) => void
  /** Accessible label for the edit button and underlying text field. */
  label: string
  placeholder?: string
  variant?: InlineEditVariant
  multiline?: boolean
  disabled?: boolean
  /** Optional held-change indicator ("held · was …") when edits are staged before apply. */
  heldPrevious?: string
  className?: string
}) {
  const [editing, setEditing] = React.useState(false)
  const [draft, setDraft] = React.useState(value)
  const focusOnOpen = React.useRef(false)
  const triggerRef = React.useRef<HTMLButtonElement | null>(null)
  const inputRef = React.useRef<HTMLInputElement | null>(null)
  const textareaRef = React.useRef<HTMLTextAreaElement | null>(null)

  React.useEffect(() => {
    if (!editing) setDraft(value)
  }, [value, editing])

  React.useEffect(() => {
    // Resuming a hidden desk replays effects. Keep the existing caret and
    // leave focus on the switcher unless the user explicitly began an edit.
    if (!editing || !focusOnOpen.current) return
    focusOnOpen.current = false
    const field = multiline ? textareaRef.current : inputRef.current
    field?.focus()
    field?.select()
  }, [editing, multiline])

  const commit = React.useCallback(() => {
    const trimmed = draft.trim()
    setEditing(false)
    if (trimmed !== value) onSave(trimmed)
    window.requestAnimationFrame(() => triggerRef.current?.focus({ preventScroll: true }))
  }, [draft, value, onSave])

  const cancel = React.useCallback(() => {
    setDraft(value)
    setEditing(false)
    window.requestAnimationFrame(() => triggerRef.current?.focus({ preventScroll: true }))
  }, [value])

  if (editing) {
    return (
      <div
        data-slot="inline-edit"
        data-editing="true"
        data-inline-draft={draft !== value ? "" : undefined}
        className={cn("flex min-w-0 flex-col gap-1.5", className)}
      >
        {multiline ? (
          <Textarea
            ref={textareaRef}
            aria-label={label}
            value={draft}
            placeholder={placeholder}
            rows={3}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault()
                cancel()
              } else if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault()
                commit()
              }
            }}
          />
        ) : (
          <Input
            ref={inputRef}
            aria-label={label}
            value={draft}
            placeholder={placeholder}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault()
                cancel()
              } else if (e.key === "Enter") {
                e.preventDefault()
                commit()
              }
            }}
          />
        )}
        <div className="flex flex-wrap items-center gap-1.5 type-label text-muted-foreground">
          <Button type="button" size="xs" onClick={commit}>
            <CheckIcon />
            Save
          </Button>
          <Button type="button" size="xs" variant="ghost" onClick={cancel}>
            <XIcon />
            Cancel
          </Button>
          <span className="ml-auto flex items-center gap-1">
            <Kbd size="xs">{multiline ? "⌘⏎" : "⏎"}</Kbd>
            <span>save</span>
            <span aria-hidden="true">·</span>
            <Kbd size="xs">Esc</Kbd>
            <span>cancel</span>
          </span>
        </div>
      </div>
    )
  }

  const isEmpty = value.trim().length === 0

  return (
    <div data-slot="inline-edit" data-editing="false" className={cn("-ms-1.5 inline-flex min-w-0 max-w-full flex-wrap items-center gap-1.5", className)}>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-label={`Edit ${label}`}
        onClick={() => {
          if (disabled) return
          focusOnOpen.current = true
          setEditing(true)
        }}
        className={cn(
          "group/inline-edit inline-flex min-w-0 max-w-full cursor-pointer items-center gap-1.5 rounded-md px-1.5 py-0.5 text-left transition-colors hover:bg-accent/70 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-default disabled:hover:bg-transparent",
          restTypeClass[variant],
          isEmpty && "text-muted-foreground",
        )}
      >
        <span className={cn("min-w-0", multiline ? "whitespace-pre-wrap break-words" : "truncate")}>
          {isEmpty ? placeholder : value}
        </span>
        {!disabled && (
          <PencilIcon
            aria-hidden="true"
            className="size-3 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover/inline-edit:opacity-100 group-focus-visible/inline-edit:opacity-100 [@media(pointer:coarse)]:opacity-70"
          />
        )}
      </button>
      {heldPrevious !== undefined && heldPrevious !== value && (
        <span
          data-slot="held-change"
          className="inline-flex min-w-0 max-w-full items-center gap-1.5 type-label text-muted-foreground"
        >
          <Badge bare size="xs" tone="attention" aria-hidden="true" />
          <span className="min-w-0 break-words whitespace-pre-wrap">held · was “{heldPrevious}”</span>
        </span>
      )}
    </div>
  )
}

export { InlineEdit }
