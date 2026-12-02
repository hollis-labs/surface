/** Browser-only evidence fixture. Real components and stores; only the server transport is simulated. */

import { EntityCard as OpsCard } from "@collection/ops/web/entity-card"
import { citeKinds as opsKinds } from "@collection/ops/web/refs"
import { EntityCard as RegistryCard } from "@collection/registry/web/entity-card"
import { citeKinds as registryKinds } from "@collection/registry/web/refs"
import { EntityCard as TrackerCard } from "@collection/trackers/web/entity-card"
import { citeKinds as trackerKinds } from "@collection/trackers/web/refs"
import type { ReactNode } from "react"
import { flushSync } from "react-dom"
import { createRoot, type Root } from "react-dom/client"
import { CardView, registerCard } from "../../../../web/src/cards/renderers"
import { type ServerCard, startCards, useCard } from "../../../../web/src/cards/store"
import { citeKindOptions, initCite, registry, watchCiteConfig } from "../../../../web/src/cite/store"
import { desk } from "../../../../web/src/desk/store"
import { installMetadata, selectedModules } from "../../../../web/src/metadata"
import type { ModuleWeb } from "../../../../web/src/sdk/types"

const modules: Record<string, ModuleWeb> = {
  ops: {
    views: {},
    citeKinds: opsKinds,
    cards: { "ops.workstream": OpsCard, "ops.agent": OpsCard, "ops.host": OpsCard },
  },
  registry: { views: {}, citeKinds: registryKinds, cards: { "registry.record": RegistryCard } },
  trackers: { views: {}, citeKinds: trackerKinds, cards: { "tracker.item": TrackerCard } },
}

interface RequestLog {
  path: string
  method: string
  body?: unknown
}
interface Pending {
  id: string
  signal?: AbortSignal | null
  resolve: (response: Response) => void
  released: boolean
}
const requests: RequestLog[] = []
const pending: Pending[] = []
const unexpected: string[] = []
const records = new Map<string, ServerCard>()
let root: Root | undefined
let cleanup = () => {}
let stopCite = () => {}
const response = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } })

function resolved(id: string, title = `Hydrated ${id}`) {
  return {
    results: {
      [id]: {
        title,
        description: "Resolved from the mocked Cite transport.",
        status: { label: "ready", tone: "success" },
        open: { command: "registry.open", args: { id, via: "cite" } },
      },
    },
  }
}

// Abort is observed but intentionally not obeyed: late transport completion must not
// overwrite a newer payload or a remounted component even without transport cooperation.
const transport: typeof fetch = async (input, options) => {
  const url = new URL(String(input), location.href)
  const path = url.pathname + url.search
  const method = options?.method ?? "GET"
  const body = typeof options?.body === "string" ? JSON.parse(options.body) : undefined
  requests.push({ path, method, body })
  if (path === "/api/cite")
    return response({
      kinds: [
        { kind: "ops.workstream", label: "Workstream", module: "ops" },
        { kind: "registry.record", label: "Record", module: "registry" },
        { kind: "tracker.item", label: "Tracker item", module: "trackers" },
      ],
    })
  if (path === "/api/cards?late=1") return response([])
  if (url.pathname === "/api/cite/resolve") {
    const ids = url.searchParams.getAll("id")
    if (ids.length === 1 && ids[0].includes("slow-")) {
      return new Promise<Response>((resolve) =>
        pending.push({ id: ids[0], signal: options?.signal, resolve, released: false }),
      )
    }
    return response({ results: Object.fromEntries(ids.map((id) => [id, resolved(id).results[id]])) })
  }
  if (url.pathname.startsWith("/api/commands/") && method === "POST") return response({ result: {} })
  const match = /^\/api\/cards\/([^/]+)\/response$/.exec(url.pathname)
  if (match && method === "POST") {
    const card = records.get(decodeURIComponent(match[1]))
    if (!card) throw new Error("No fixture card for response")
    const updated = { ...card, status: body.status, outcome: body, revision: (card.revision ?? 0) + 1 }
    records.set(card.id, updated)
    return response(updated)
  }
  unexpected.push(`${method} ${path}`)
  throw new Error(`Unexpected transport: ${method} ${path}`)
}

function LiveCard({ card }: { card: ServerCard }) {
  const updated = useCard(card.id)
  return (
    <section data-case={card.id} className="min-w-0">
      <CardView card={updated ?? card} />
    </section>
  )
}

export function show(cards: ServerCard[]) {
  for (const card of cards) records.set(card.id, card)
  root ??= createRoot(document.getElementById("root") as HTMLElement)
  flushSync(() =>
    root?.render(
      <main className="grid grid-cols-1 items-start gap-4 p-4 md:grid-cols-2">
        {cards.map((card) => (
          <LiveCard key={card.id} card={card} />
        ))}
      </main>,
    ),
  )
}

export async function start() {
  globalThis.fetch = transport
  stopCite = watchCiteConfig()
  await initCite(true)
  startCards()
  select(["ops", "registry", "trackers"])
}

export function select(ids: string[]) {
  cleanup()
  cleanup = installMetadata(
    selectedModules(
      modules,
      ids.map((id) => ({ id })),
    ),
    registry,
    citeKindOptions,
    {
      register: (kind, version, render) => registerCard(kind, version, (props) => render(props) as ReactNode),
      desk,
      api: (id) => ({
        get: async () => {
          throw Error(`Unexpected ${id} module get`)
        },
        post: async () => {
          throw Error(`Unexpected ${id} module post`)
        },
        put: async () => {
          throw Error(`Unexpected ${id} module put`)
        },
        del: async () => {
          throw Error(`Unexpected ${id} module delete`)
        },
        url: (path) => `/api/m/${id}/${path}`,
      }),
      draw: (Component, props) => <Component {...props} />,
    },
  )
}

export function release(id: string, title: string) {
  const found = pending.filter((entry) => entry.id === id && !entry.released)
  if (!found.length) throw new Error(`No pending request for ${id}`)
  for (const entry of found) {
    entry.released = true
    entry.resolve(response(resolved(id, title)))
  }
}
export const evidence = () => ({
  requests,
  unexpected,
  pending: pending.map(({ id, signal, released }) => ({
    id,
    aborted: signal?.aborted ?? false,
    hasSignal: !!signal,
    released,
  })),
})
export function unmount() {
  flushSync(() => root?.unmount())
  root = undefined
}
export function stop() {
  unmount()
  cleanup()
  stopCite()
}
