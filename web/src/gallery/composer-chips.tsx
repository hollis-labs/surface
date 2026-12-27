/**
 * Known references in the owner's own message become chips: in the composer (marks behind the
 * unchanged text), and in the sent turn (chips that say exactly what was written). Backspace just
 * after a chip, or Escape just after a paste, keeps it as text. What is sent is the base composer's
 * trimmed text, byte for byte. A fixture: nothing is sent anywhere.
 */
import { useId, useState } from "react"
import { Message, MessageContent, MessageHeader } from "@/components/ui/message"
import { PromptInput, PromptInputFooter, PromptInputSubmit, PromptInputTextarea } from "@/components/ui/prompt-input"
import { keepPlainReferences, useComposerChips, usePlainReferences } from "../cite/composer.ts"
import { CiteText } from "../cite/ui.tsx"

const START =
  "Handoff in web/src/cite/ui.tsx:240 and the review https://example.com/review/index.html, see CW-20990101-0007."

function SentText({ id, text }: { id: string; text: string }) {
  return <CiteText text={text} asWritten plain={usePlainReferences(id)} />
}

export function ComposerChipsFixture() {
  const [draft, setDraft] = useState(START)
  // Each sent turn has its own id: what it keeps as text is its own, whatever other turns say.
  const [sent, setSent] = useState<{ id: string; text: string }[]>([])
  const chips = useComposerChips(draft)
  const live = useId()
  return (
    <div className="flex w-full max-w-2xl flex-col gap-3">
      <div data-slot="sent-turns" className="flex flex-col gap-2">
        {sent.map(({ id, text }) => (
          <Message key={id} from="user">
            <MessageContent>
              <MessageHeader who="You" />
              <div data-slot="sent-display">
                <SentText id={id} text={text} />
              </div>
            </MessageContent>
          </Message>
        ))}
      </div>
      <PromptInput
        onSubmit={(e) => {
          e.preventDefault()
          // As the base composer: the draft, trimmed. Chips never change it.
          const text = draft.trim()
          if (!text) return
          // The turn's own id, as a send makes it: what it keeps as text is bound to it.
          const id = `turn-${sent.length + 1}`
          keepPlainReferences(id, chips.plainKeys(text))
          setSent((s) => [...s, { id, text }])
          setDraft("")
        }}
      >
        <PromptInputTextarea
          value={draft}
          aria-label="Message"
          aria-describedby={live}
          placeholder="Message…"
          marks={chips.marks}
          onChange={(e) => setDraft(e.target.value)}
          onPaste={chips.onPaste}
          onSelect={chips.onSelect}
          onKeyDown={chips.onKeyDown}
        />
        <PromptInputFooter>
          <span className="type-meta text-muted-foreground">
            {chips.chips.length} reference{chips.chips.length === 1 ? "" : "s"} · Backspace after one keeps it as text
          </span>
          <PromptInputSubmit status="ready" disabled={!draft.trim()} />
        </PromptInputFooter>
      </PromptInput>
      <p id={live} role="status" aria-live="polite" className="sr-only">
        {chips.announcement}
      </p>
      <pre data-slot="wire" hidden>
        {JSON.stringify(sent.map((s) => s.text))}
      </pre>
    </div>
  )
}
