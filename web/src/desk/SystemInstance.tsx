/**
 * SystemInstance: embeddable system instance views for Files, Notes, and Browser (`P2` / `P5`).
 *
 * Contract Rule 4 (System instances inside a module):
 * When a module needs to show a file, a note or a web page that is part of its item (for example,
 * a workstream's spec, a design job's screenshot, or a note's external link), it opens an instance
 * of Files, Notes or Browser tiled inside its own window (`<WindowStage tool={...} />`), rather than
 * re-pointing that tool's window on the desk. The inner tile header carries a pop-out button that
 * opens the item in a new keyed window of that tool without hijacking the tool's existing window.
 */
import { useCallback, useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Markdown } from "@/components/ui/markdown"
import { MessageNotice } from "@/components/ui/message"
import { Spinner } from "@/components/ui/spinner"
import { citeMarkdownExtensions } from "../cite/ui"
import { Icon } from "../sdk"
import { call } from "../sdk/runtime"
import { ObjectActionsMenu } from "./ObjectActionsMenu"
import { desk } from "./store"
import { WindowPaneHeader } from "./WindowPane"

export type SystemInstanceTarget =
  | { kind: "browser"; url: string; title?: string }
  | { kind: "file"; place: string; path: string; title?: string }
  | { kind: "note"; path: string; title?: string }

export interface SystemInstancePaneProps {
  target: SystemInstanceTarget
  onClose?: () => void
}

const IMAGE_RE = /\.(png|jpe?g|gif|webp|avif|bmp|ico|svg)$/i
const MARKDOWN_RE = /\.(md|markdown)$/i

export function SystemInstancePane({ target, onClose }: SystemInstancePaneProps) {
  if (target.kind === "browser") {
    return <BrowserInstancePane url={target.url} title={target.title} onClose={onClose} />
  }
  if (target.kind === "file") {
    return <FileInstancePane place={target.place} path={target.path} title={target.title} onClose={onClose} />
  }
  return <NoteInstancePane path={target.path} title={target.title} onClose={onClose} />
}

function BrowserInstancePane({ url, title, onClose }: { url: string; title?: string; onClose?: () => void }) {
  const [page, setPage] = useState<{
    url: string
    final_url?: string
    title?: string
    text?: string
    framable?: boolean
  } | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [readerMode, setReaderMode] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError("")
    try {
      const res = await call<{
        url: string
        final_url?: string
        title?: string
        text?: string
        framable?: boolean
      }>("GET", `/api/m/browser/read?url=${encodeURIComponent(url)}`)
      setPage(res)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load page.")
    } finally {
      setLoading(false)
    }
  }, [url])

  useEffect(() => {
    void load()
  }, [load])

  const displayTitle = page?.title || title || url
  const popOut = () => {
    void desk.open("browser", {
      key: `browser:${url}:${Date.now()}`,
      title: displayTitle,
      args: { url },
    })
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <WindowPaneHeader
        title={displayTitle}
        systemLabel="Browser"
        icon="globe"
        actions={
          <>
            <Button
              size="xs"
              variant={readerMode ? "secondary" : "ghost"}
              onClick={() => setReaderMode((v) => !v)}
              title="Toggle Reader mode"
            >
              <Icon name="book-open" size={12} />
              Reader
            </Button>
            <ObjectActionsMenu
              object={{
                kind: "url",
                id: url,
                title: displayTitle,
                url,
              }}
              size="icon-xs"
            />
          </>
        }
        onPopOut={popOut}
        popOutTitle="Open in a new Browser window"
        onClose={onClose}
      />
      <div className="min-h-0 flex-1 overflow-auto">
        {loading ? (
          <div className="grid h-48 place-items-center">
            <Spinner />
          </div>
        ) : error ? (
          <div className="p-3">
            <MessageNotice tone="error">
              <div className="flex items-center justify-between gap-2">
                <span>{error}</span>
                <Button size="xs" variant="outline" onClick={() => void load()}>
                  Retry
                </Button>
              </div>
            </MessageNotice>
          </div>
        ) : !readerMode && page?.framable ? (
          <iframe
            src={page.final_url || url}
            title={displayTitle}
            sandbox="allow-scripts allow-same-origin allow-forms"
            className="size-full border-0 bg-background"
          />
        ) : (
          <article className="mx-auto max-w-2xl p-4">
            <Markdown size="document" {...citeMarkdownExtensions}>
              {page?.text || `*Opened [${url}](${url})*`}
            </Markdown>
          </article>
        )}
      </div>
    </div>
  )
}

function FileInstancePane({
  place,
  path,
  title,
  onClose,
}: {
  place: string
  path: string
  title?: string
  onClose?: () => void
}) {
  const [text, setText] = useState("")
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const isImage = IMAGE_RE.test(path)
  const isMarkdown = MARKDOWN_RE.test(path)
  const rawUrl = `/api/m/files/raw?place=${encodeURIComponent(place)}&path=${encodeURIComponent(path)}`

  const load = useCallback(async () => {
    if (isImage) {
      setLoading(false)
      return
    }
    setLoading(true)
    setError("")
    try {
      const res = await call<{ text: string }>(
        "GET",
        `/api/m/files/read?place=${encodeURIComponent(place)}&path=${encodeURIComponent(path)}`,
      )
      if (typeof res.text !== "string") throw new Error("The files service returned an invalid text response.")
      setText(res.text)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not read file.")
    } finally {
      setLoading(false)
    }
  }, [place, path, isImage])

  useEffect(() => {
    void load()
  }, [load])

  const displayTitle = title || path.split("/").pop() || path
  const popOut = () => {
    const folder = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : ""
    void desk.open("files", {
      key: `files:${place}:${path}:${Date.now()}`,
      title: displayTitle,
      args: { place, path: folder, select: path },
    })
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <WindowPaneHeader
        title={displayTitle}
        systemLabel="Files"
        icon="folder"
        actions={
          <ObjectActionsMenu
            object={{
              kind: "files.file",
              id: `${place}:${path}`,
              title: displayTitle,
              path,
            }}
            size="icon-xs"
          />
        }
        onPopOut={popOut}
        popOutTitle="Open in a new Files window"
        onClose={onClose}
      />
      <div className="min-h-0 flex-1 overflow-auto p-3">
        {loading ? (
          <div className="grid h-48 place-items-center">
            <Spinner />
          </div>
        ) : error ? (
          <MessageNotice tone="error">
            <div className="flex items-center justify-between gap-2">
              <span>{error}</span>
              <Button size="xs" variant="outline" onClick={() => void load()}>
                Retry
              </Button>
            </div>
          </MessageNotice>
        ) : isImage ? (
          <div className="grid place-items-center">
            <img src={rawUrl} alt={displayTitle} className="max-h-full max-w-full rounded border border-border" />
          </div>
        ) : !text ? (
          <MessageNotice>This file is empty.</MessageNotice>
        ) : isMarkdown ? (
          <article className="mx-auto max-w-2xl">
            <Markdown size="document" {...citeMarkdownExtensions}>
              {text}
            </Markdown>
          </article>
        ) : (
          <pre className="type-identifier m-0 overflow-x-auto whitespace-pre-wrap rounded-sm bg-muted/40 p-3 type-chrome text-foreground">
            {text}
          </pre>
        )}
      </div>
    </div>
  )
}

function NoteInstancePane({ path, title, onClose }: { path: string; title?: string; onClose?: () => void }) {
  const [note, setNote] = useState<{ title?: string; text?: string } | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")

  const load = useCallback(async () => {
    setLoading(true)
    setError("")
    try {
      const res = await call<{ note?: { title?: string; text?: string }; title?: string; text?: string }>(
        "GET",
        `/api/m/notes/note?path=${encodeURIComponent(path)}`,
      )
      setNote(res.note ?? res)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not read note.")
    } finally {
      setLoading(false)
    }
  }, [path])

  useEffect(() => {
    void load()
  }, [load])

  const displayTitle = note?.title || title || path
  const popOut = () => {
    void desk.open("notes", {
      key: `notes:${path}:${Date.now()}`,
      title: displayTitle,
      args: { path },
    })
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <WindowPaneHeader
        title={displayTitle}
        systemLabel="Notes"
        icon="notebook-pen"
        actions={
          <ObjectActionsMenu
            object={{
              kind: "notes.note",
              id: path,
              title: displayTitle,
              body: note?.text,
            }}
            size="icon-xs"
          />
        }
        onPopOut={popOut}
        popOutTitle="Open in a new Notes window"
        onClose={onClose}
      />
      <div className="min-h-0 flex-1 overflow-auto p-4">
        {loading ? (
          <div className="grid h-48 place-items-center">
            <Spinner />
          </div>
        ) : error ? (
          <MessageNotice tone="error">
            <div className="flex items-center justify-between gap-2">
              <span>{error}</span>
              <Button size="xs" variant="outline" onClick={() => void load()}>
                Retry
              </Button>
            </div>
          </MessageNotice>
        ) : (
          <article className="mx-auto max-w-2xl">
            <Markdown size="document" {...citeMarkdownExtensions}>
              {note?.text ?? ""}
            </Markdown>
          </article>
        )}
      </div>
    </div>
  )
}
