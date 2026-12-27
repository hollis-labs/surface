/**
 * Under a message: a strip of thumbnails for the images, videos and sounds it refers to, so media
 * shows itself instead of being read as an address. Each thumbnail opens its record (the player
 * or the full image). References that need looking up (a file in one of the owner's places) are
 * looked up like their chips; one that cannot be shown is left out.
 */
import { AudioLines, Image as ImageIcon, Video } from "lucide-react"
import { useMemo } from "react"
import { type CiteMediaItem, CiteMediaStrip } from "@/components/ui/cite-preview"
import { contentTypeOf, isMedia } from "./content.ts"
import { detect, type RefIdentity, uniqueRefs } from "./core/index.ts"
import { canResolve, openCiteDrawer, registry, useRefState } from "./store.ts"
import { contentURL } from "./templates.tsx"

const ICON = { image: ImageIcon, video: Video, audio: AudioLines } as const

/** The media references in a text, in order, each once. */
export function mediaRefs(text: string): RefIdentity[] {
  return uniqueRefs(detect(text, registry)).filter((r) => isMedia(contentTypeOf(r)))
}

const labelOf = (canonical: string) => {
  const tail = canonical
    .replace(/[?#].*$/, "")
    .split("/")
    .filter(Boolean)
    .pop()
  if (!tail) return canonical
  try {
    return decodeURIComponent(tail)
  } catch {
    return tail
  }
}

function MediaThumb({ refId, windowId }: { refId: RefIdentity; windowId?: string }) {
  const resolvable = canResolve(refId.kind)
  const state = useRefState(refId.kind, refId.canonical, resolvable)
  const entity = state.status === "found" ? state.entity : undefined
  const type = contentTypeOf(refId, entity)
  const src = isMedia(type)
    ? type === "image"
      ? (entity?.preview?.image ?? contentURL(refId, entity))
      : contentURL(refId, entity)
    : undefined
  const item = useMemo<CiteMediaItem | undefined>(() => {
    if (!src || !isMedia(type)) return undefined
    const Icon = ICON[type]
    return {
      key: `${refId.kind}:${refId.canonical}`,
      type,
      src,
      label: entity?.chipLabel || labelOf(refId.canonical),
      icon: <Icon aria-hidden="true" />,
    }
  }, [src, type, refId.kind, refId.canonical, entity?.chipLabel])
  if (!item) return null
  return <CiteMediaStrip items={[item]} className="contents" onOpen={() => openCiteDrawer(refId, windowId)} />
}

/** The strip under a message for the media its text refers to; nothing when there is none. */
export function CiteMessageMedia({ text, windowId }: { text: string; windowId?: string }) {
  const refs = useMemo(() => mediaRefs(text), [text])
  if (!refs.length) return null
  return (
    <div data-slot="cite-message-media" className="my-1 flex flex-wrap gap-2">
      {refs.map((r) => (
        <MediaThumb key={`${r.kind}:${r.canonical}`} refId={r} windowId={windowId} />
      ))}
    </div>
  )
}
