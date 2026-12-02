/**
 * Test support for chat-render.test.ts: an agent's text turn drawn exactly as the Agent chat
 * draws it (ItemView, flat, under the page's MarkdownExtensions with Cite), for a server
 * render in Node and for a page in a browser. Nothing here is a stand-in: the item, Markdown,
 * remarkCite, CiteRef and CiteChip are the page's own. The test bundles this file.
 */

import { citeKinds } from "@collection/tether/web/refs.ts"
import type { ChatItem } from "@hollis-labs/surface-chat"
import { createElement } from "react"
import { createRoot } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { MarkdownExtensions } from "@/components/ui/markdown"
import { ItemView } from "../../../../web/src/agent/items"
import { initCite, registry, requestRef, watchCiteConfig } from "../../../../web/src/cite/store.ts"
import { citeMarkdownExtensions } from "../../../../web/src/cite/ui.tsx"

for (const kind of citeKinds()) registry.register(kind)
watchCiteConfig()

export { initCite, requestRef }

const turn = (items: ChatItem[]) =>
  createElement(
    MarkdownExtensions,
    { value: citeMarkdownExtensions },
    items.map((item) =>
      createElement(
        "div",
        { key: item.id, "data-item": item.id },
        createElement(ItemView, { item, name: "Agent", variant: "flat", copyButton: false }),
      ),
    ),
  )

/** The turns as the chat window draws them, as HTML. */
export const renderItems = (items: ChatItem[]) => renderToStaticMarkup(turn(items))

/** The turns drawn into an element of a live page. */
export function mountItems(el: Element, items: ChatItem[]) {
  createRoot(el).render(turn(items))
}
