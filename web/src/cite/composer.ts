// References in what the owner types or pastes, shown as chips while they write and in the sent
// message. Presentation only: the text is never changed. What the agent receives, and what the
// message says, is exactly what was typed. A chip the owner does not want (Backspace just after
// it, or Escape just after pasting it) is kept as plain text, in the composer and in the message.
import {
  type ClipboardEvent,
  type KeyboardEvent,
  type SyntheticEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { type ComposerRef, composerRefs, type Detect } from "./composer-core.ts"
import { detect, familyOf, type RefFamily } from "./core/index.ts"
import { kindLabel, registry } from "./store.ts"

export { type ComposerRef, composerRefs, plainReferences, rememberPlainReferences } from "./composer-core.ts"

const pageDetect: Detect = (text) => detect(text, registry)
const pageFamily = (kind: string) => familyOf(kind, registry.get(kind))

// ---- the composer ----

export interface ComposerChips {
  /** The chips to draw behind the text (PromptInputTextarea's marks). */
  marks: { start: number; end: number; family: RefFamily }[]
  /** The references shown as chips now. */
  chips: ComposerRef[]
  /** Keys of the references kept as plain text, to remember with the sent text. */
  plain: ReadonlySet<string>
  onPaste: (e: ClipboardEvent<HTMLTextAreaElement>) => void
  /** Call first in the textarea's onKeyDown; it prevents the default for a key it used. */
  onKeyDown: (e: KeyboardEvent<HTMLTextAreaElement>) => void
  /** Call in the textarea's onSelect: a move of the caret ends "just after a paste". */
  onSelect: (e: SyntheticEvent<HTMLTextAreaElement>) => void
  /** What was just recognised or undone, for a polite live region tied to the textarea. */
  announcement: string
}

const describe = (refs: ComposerRef[]) => refs.map((r) => `${kindLabel(r.kind)} ${r.raw}`).join(", ")

/**
 * Chips for a composer's text. Known references pasted or typed show as chips; Backspace just after
 * a chip, or Escape just after a paste, keeps them as text instead. The text is never touched.
 */
export function useComposerChips(text: string, find: Detect = pageDetect): ComposerChips {
  const refs = useMemo(() => composerRefs(text, find, pageFamily), [text, find])
  const [plain, setPlain] = useState<ReadonlySet<string>>(() => new Set())
  const [announcement, setAnnouncement] = useState("")
  // The keys of the chips the last paste made, while the caret has not moved since.
  const pasted = useRef<string[]>([])
  const pending = useRef<{ start: number; end: number } | null>(null)
  const keysBefore = useRef<Set<string>>(new Set())

  // An emptied composer (sent, or cleared) starts afresh.
  useEffect(() => {
    if (text === "") {
      setPlain(new Set())
      pasted.current = []
    }
  }, [text])

  // After a paste lands in the text: the chips it made are the new ones within what was pasted.
  useEffect(() => {
    const p = pending.current
    if (!p) return
    pending.current = null
    const made = refs.filter((r) => r.start < p.end && r.end > p.start && !keysBefore.current.has(r.key))
    pasted.current = made.map((r) => r.key)
    if (made.length) setAnnouncement(`Recognised ${describe(made)}. Escape keeps it as text.`)
  }, [refs])

  const chips = useMemo(() => refs.filter((r) => !plain.has(r.key)), [refs, plain])
  const keep = useCallback((keys: string[], said: ComposerRef[]) => {
    setPlain((was) => new Set([...was, ...keys]))
    setAnnouncement(`Kept as text: ${describe(said)}.`)
  }, [])

  const onPaste = useCallback(
    (e: ClipboardEvent<HTMLTextAreaElement>) => {
      const pastedText = e.clipboardData.getData("text/plain")
      const start = e.currentTarget.selectionStart
      keysBefore.current = new Set(refs.map((r) => r.key))
      pending.current = { start, end: start + pastedText.length }
    },
    [refs],
  )

  const onKeyDown = useCallback(
    (e: KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.nativeEvent.isComposing || e.altKey || e.metaKey || e.ctrlKey) return
      const ta = e.currentTarget
      if (e.key === "Escape") {
        const undo = chips.filter((c) => pasted.current.includes(c.key))
        pasted.current = []
        if (!undo.length) return
        e.preventDefault()
        e.stopPropagation()
        keep(
          undo.map((c) => c.key),
          undo,
        )
        return
      }
      if (e.key === "Backspace" && ta.selectionStart === ta.selectionEnd) {
        const chip = chips.find((c) => c.end === ta.selectionStart)
        pasted.current = []
        if (!chip) return
        e.preventDefault()
        keep([chip.key], [chip])
        return
      }
      if (e.key.length === 1 || e.key === "Enter" || e.key === "Delete") pasted.current = []
    },
    [chips, keep],
  )

  const onSelect = useCallback((e: SyntheticEvent<HTMLTextAreaElement>) => {
    // Escape undoes a paste only while the caret is still where the paste left it.
    const ta = e.currentTarget
    if (pending.current) return
    if (ta.selectionStart !== ta.selectionEnd) pasted.current = []
  }, [])

  const marks = useMemo(() => chips.map((c) => ({ start: c.start, end: c.end, family: c.family })), [chips])
  const plainNow = useMemo(() => new Set(refs.filter((r) => plain.has(r.key)).map((r) => r.key)), [refs, plain])
  return { marks, chips, plain: plainNow, onPaste, onKeyDown, onSelect, announcement }
}
