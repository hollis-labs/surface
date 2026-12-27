// References in what the owner types or pastes, shown as chips while they write and in the sent
// message. Presentation only: the text is never changed. What the agent receives, and what the
// message says, is exactly what was typed. A chip the owner does not want (Backspace just after
// it, or Escape just after pasting it) is kept as plain text: that occurrence, in the composer and
// in the one turn it is sent in.
import {
  type ClipboardEvent,
  type KeyboardEvent,
  type SyntheticEvent,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"
import {
  type ComposerRef,
  composerRefs,
  type Detect,
  type Edit,
  keysAt,
  pastedSpan,
  plainReferencesFor,
  type Span,
  shiftSpans,
  shownRefs,
  subscribePlainReferences,
} from "./composer-core.ts"
import { familyOf, type RefFamily } from "./core/index.ts"
import { citeTextSegments, kindLabel, registry, useFoundRefs } from "./store.ts"

export { type ComposerRef, composerRefs, keepPlainReferences, plainReferencesFor } from "./composer-core.ts"

/** What a sent turn keeps as plain text, kept up to date (its send may say so after it is drawn). */
export function usePlainReferences(turn: string): ReadonlySet<string> | undefined {
  return useSyncExternalStore(subscribePlainReferences, () => plainReferencesFor(turn))
}

// As a sent message shows it (citeTextSegments), so a draft's chips are the message's.
const pageDetect: Detect = citeTextSegments
const pageFamily = (kind: string) => familyOf(kind, registry.get(kind))

// ---- the composer ----

export interface ComposerChips {
  /** The chips to draw behind the text (PromptInputTextarea's marks). */
  marks: { start: number; end: number; family: RefFamily }[]
  /** The references shown as chips now. */
  chips: ComposerRef[]
  /**
   * The keys, in `sent`, of the references kept as plain text; `sent` is what goes, starting with
   * the draft trimmed. Give them to keepPlainReferences with the turn's id (or keep them with a
   * queued message).
   */
  plainKeys: (sent: string) => string[]
  /**
   * The draft is about to become `draft` by `edit` (what replaces which part of the text now): the
   * references the edit puts in with these keys (keys in `edit.text`) are kept as plain text, and
   * those kept in the rest move with it. A queued message taken back to edit keeps what was chosen
   * for it, and the draft it joins keeps its own.
   */
  keepAsText: (draft: string, keys: Iterable<string>, edit: Edit) => void
  onPaste: (e: ClipboardEvent<HTMLTextAreaElement>) => void
  /** Call first in the textarea's onKeyDown; it prevents the default for a key it used. */
  onKeyDown: (e: KeyboardEvent<HTMLTextAreaElement>) => void
  /** Call in the textarea's onSelect: a move of the caret ends "just after a paste". */
  onSelect: (e: SyntheticEvent<HTMLTextAreaElement>) => void
  /** What was just recognised or undone, for a polite live region tied to the textarea. */
  announcement: string
}

interface State {
  text: string
  /** Where the references kept as text are. */
  plain: Span[]
  /** What the last paste put in, while nothing has moved or changed since. */
  pasted: Span | null
}

const describe = (refs: ComposerRef[]) => refs.map((r) => `${kindLabel(r.kind)} ${r.raw}`).join(", ")
const at = (r: Span) => (s: Span) => s.start === r.start && s.end === r.end
const overlaps = (r: Span, s: Span) => r.start < s.end && r.end > s.start
const MODIFIERS = new Set(["Shift", "Control", "Alt", "Meta", "CapsLock", "Fn", "OS", "Hyper", "Super"])

/**
 * Chips for a composer's text. Known references pasted or typed show as chips; Backspace just after
 * a chip, or Escape just after a paste (the caret not moved), keeps them as text instead. The text
 * is never touched.
 */
export function useComposerChips(text: string, find: Detect = pageDetect): ComposerChips {
  const all = useMemo(() => composerRefs(text, find, pageFamily), [text, find])
  // A bare ULID is a chip only once it resolves to a record; until then it is not a reference here.
  const waiting = useMemo(() => all.filter((r) => r.verify), [all])
  const found = useFoundRefs(waiting)
  // The references shown: rebuilt from this text's references (their offsets now) whenever the text
  // changes, and when one waiting for its record resolves.
  const resolved = waiting.filter((r) => found(r.kind, r.canonical)).map((r) => r.key)
  const resolvedKey = resolved.join("\u0001")
  const refs = useMemo(
    () => shownRefs(all, new Set(resolvedKey ? resolvedKey.split("\u0001") : [])),
    [all, resolvedKey],
  )
  const [state, setState] = useState<State>(() => ({ text, plain: [], pasted: null }))
  const [announcement, setAnnouncement] = useState("")
  // The edit about to happen (a key, a paste), from the text it applies to.
  const edit = useRef<{ prev: string; edit: Edit; paste: boolean } | null>(null)
  // Spans to keep as text when the draft becomes a given text.
  const restore = useRef<{ text: string; spans: Span[] } | null>(null)

  // Where things are in this text: the last state moved through the edit that made it.
  const now = useMemo<State>(() => {
    if (state.text === text) return state
    if (text === "") return { text, plain: [], pasted: null }
    const e = edit.current?.prev === state.text ? edit.current : null
    const plain = shiftSpans(state.text, text, state.plain, e?.edit)
    const pasted = e?.paste ? (pastedSpan(state.text, text, e.edit) ?? null) : null
    const back = restore.current?.text === text ? restore.current.spans : null
    // Only where they are references in this text still.
    if (back)
      for (const r of refs) if (back.some(at(r)) && !plain.some(at(r))) plain.push({ start: r.start, end: r.end })
    return { text, plain, pasted }
  }, [state, text, refs])

  useLayoutEffect(() => {
    if (now === state) return
    if (restore.current?.text === now.text) restore.current = null
    edit.current = null
    if (now.pasted && now.pasted !== state.pasted) {
      const p = now.pasted
      const made = refs.filter((r) => overlaps(r, p) && !now.plain.some(at(r)))
      if (made.length) setAnnouncement(`Recognised ${describe(made)}. Escape keeps it as text.`)
    }
    setState(now)
  }, [now, state, refs])

  const chips = useMemo(() => refs.filter((r) => !now.plain.some(at(r))), [refs, now])

  const keep = useCallback(
    (undo: ComposerRef[]) => {
      setState({ ...now, plain: [...now.plain, ...undo.map((r) => ({ start: r.start, end: r.end }))], pasted: null })
      setAnnouncement(`Kept as text: ${describe(undo)}.`)
    },
    [now],
  )
  const forgetPaste = useCallback(() => {
    if (now.pasted) setState({ ...now, pasted: null })
  }, [now])

  const onPaste = useCallback((e: ClipboardEvent<HTMLTextAreaElement>) => {
    const ta = e.currentTarget
    // A textarea keeps line ends as LF.
    const pasted = e.clipboardData.getData("text/plain").replace(/\r\n?/g, "\n")
    edit.current = {
      prev: ta.value,
      edit: { start: ta.selectionStart, end: ta.selectionEnd, text: pasted },
      paste: true,
    }
  }, [])

  const onKeyDown = useCallback(
    (e: KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.nativeEvent.isComposing || MODIFIERS.has(e.key)) return
      const ta = e.currentTarget
      const s = ta.selectionStart
      const collapsed = s === ta.selectionEnd
      if (e.key === "Escape") {
        // Only for the paste just made, with the caret still where it left it.
        const p = now.pasted
        if (!p || !collapsed || s !== p.end || ta.value !== text) return forgetPaste()
        const undo = chips.filter((c) => overlaps(c, p))
        if (!undo.length) return forgetPaste()
        e.preventDefault()
        e.stopPropagation()
        keep(undo)
        return
      }
      if (e.altKey || e.metaKey || e.ctrlKey) return forgetPaste()
      if (e.key === "Backspace" && collapsed) {
        const chip = chips.find((c) => c.end === s)
        if (chip) {
          e.preventDefault()
          keep([chip])
          return
        }
      }
      // What the key will do, so a reference kept as text stays the one it was.
      const typed =
        e.key === "Backspace"
          ? { start: collapsed ? Math.max(0, s - 1) : s, end: ta.selectionEnd, text: "" }
          : e.key === "Delete"
            ? { start: s, end: collapsed ? s + 1 : ta.selectionEnd, text: "" }
            : e.key === "Enter"
              ? { start: s, end: ta.selectionEnd, text: "\n" }
              : e.key.length === 1
                ? { start: s, end: ta.selectionEnd, text: e.key }
                : null
      edit.current = typed ? { prev: ta.value, edit: typed, paste: false } : null
      forgetPaste()
    },
    [now, text, chips, keep, forgetPaste],
  )

  const onSelect = useCallback(
    (e: SyntheticEvent<HTMLTextAreaElement>) => {
      // Escape undoes a paste only while the caret is still where the paste left it.
      const ta = e.currentTarget
      const p = now.pasted
      if (!p || edit.current?.paste) return
      if (ta.selectionStart !== ta.selectionEnd || ta.selectionStart !== p.end) forgetPaste()
    },
    [now, forgetPaste],
  )

  const plainKeys = useCallback(
    (sent: string) => keysAt(text, sent, now.plain, composerRefs(sent, find, pageFamily)),
    [text, now, find],
  )

  const keepAsText = useCallback(
    (draft: string, keys: Iterable<string>, change: Edit) => {
      const set = new Set(keys)
      const spans = composerRefs(change.text, find, pageFamily)
        .filter((r) => set.has(r.key))
        .map((r) => ({ start: change.start + r.start, end: change.start + r.end }))
      if (draft === text) {
        const plain = [...now.plain]
        for (const s of spans) if (refs.some(at(s)) && !plain.some(at(s))) plain.push(s)
        setState({ ...now, plain })
        return
      }
      // The edit says where the draft's own kept references go (the text alone cannot, when it repeats them).
      edit.current = { prev: text, edit: change, paste: false }
      restore.current = { text: draft, spans }
    },
    [text, now, refs, find],
  )

  const marks = useMemo(() => chips.map((c) => ({ start: c.start, end: c.end, family: c.family })), [chips])
  return { marks, chips, plainKeys, keepAsText, onPaste, onKeyDown, onSelect, announcement }
}
