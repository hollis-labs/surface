/**
 * Core Start board (docs/taste.md §8):
 * A board of live widgets, not a page of links — a capture bar across the top, "Needs you" first
 * (oldest waiting first, holding the board's single primary action), live core widgets, and any
 * module-contributed widgets registered via registerStartWidget.
 */
import { type FormEvent, useCallback, useEffect, useMemo, useState } from "react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Item, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle, ItemTrailing } from "@/components/ui/item"
import { Kbd } from "@/components/ui/kbd"
import { MetaLine } from "@/components/ui/meta-line"
import { Widget, WidgetBoard, WidgetBody, WidgetFooter, WidgetHeader, WidgetMore } from "@/components/ui/widget"
import { isClaimed, isLive, type ServerCard, startCards } from "../cards/store"
import { Icon, type Mark, type ViewProps } from "../sdk"
import { useSavedObjects } from "../sdk/objectActions"
import { requestAge } from "../sdk/requests"
import { call, onEvent } from "../sdk/runtime"
import { useStartWidgets } from "../sdk/widgets"
import { openItem } from "./openLink"
import { isRequestCard } from "./request-contract"
import { useSettledSubjects } from "./settlement"
import { app, desk as deskClient, type LayoutDef, listLayouts, loadLayout } from "./store"

function cardTitle(c: ServerCard): string {
  const p = (c.payload ?? {}) as { question?: string; summary?: string }
  return c.title || p.question || p.summary || "Request"
}

function cardAgent(c: ServerCard): string {
  return c.agent || (c.source === "agent" ? "Agent" : c.source || "App")
}

export function StartBoard({
  desk = deskClient,
  onOpenPalette,
  embedded = false,
}: Partial<Pick<ViewProps, "desk">> & {
  onOpenPalette?: () => void
  /** True when rendered directly on an empty desk rather than inside a Start window. */
  embedded?: boolean
}) {
  useEffect(startCards, [])
  const [capture, setCapture] = useState("")
  const settled = useSettledSubjects()
  const [loadedCards, setWaitingCards] = useState<ServerCard[]>([])
  const waitingCards = loadedCards.filter((c) => !settled.has(`card:${c.id}`))
  const [cardsState, setCardsState] = useState<"loading" | "ready" | "error">("loading")
  const [marks, setMarks] = useState<Mark[]>([])
  const [marksState, setMarksState] = useState<"loading" | "ready" | "error">("loading")
  const [layouts, setLayouts] = useState<LayoutDef[]>([])
  const [layoutsLoaded, setLayoutsLoaded] = useState(false)

  const saved = useSavedObjects()
  const manifest = app()
  const installedModules = useMemo(() => manifest.modules.map((m) => m.id), [manifest.modules])
  const moduleWidgets = useStartWidgets(installedModules)

  const loadWaiting = useCallback(async () => {
    try {
      const result = await call<ServerCard[]>("GET", "/api/cards?late=1")
      const live = (result ?? [])
        .filter((c) => isRequestCard(c) && !isClaimed(c) && isLive(c))
        // Oldest waiting first (docs/taste.md §8).
        .sort((a, b) => (a.created ?? "").localeCompare(b.created ?? ""))
      setWaitingCards(live)
      setCardsState("ready")
    } catch {
      setCardsState("error")
    }
  }, [])

  const loadMarks = useCallback(async () => {
    try {
      const result = await call<Mark[]>("GET", "/api/marks")
      const open = (result ?? []).filter((m) => m.status !== "resolved")
      setMarks(open)
      setMarksState("ready")
    } catch {
      setMarksState("error")
    }
  }, [])

  const loadSavedLayouts = useCallback(async () => {
    try {
      const result = await listLayouts()
      setLayouts(result ?? [])
    } catch {
      setLayouts([])
    } finally {
      setLayoutsLoaded(true)
    }
  }, [])

  useEffect(() => {
    void loadWaiting()
    void loadMarks()
    void loadSavedLayouts()
    const offCards = onEvent("cards.changed", () => void loadWaiting())
    const offMarks = onEvent("marks.changed", () => void loadMarks())
    return () => {
      offCards()
      offMarks()
    }
  }, [loadWaiting, loadMarks, loadSavedLayouts])

  const submitCapture = (e: FormEvent) => {
    e.preventDefault()
    const text = capture.trim()
    if (!text) {
      onOpenPalette?.()
      return
    }
    const q = text.toLowerCase()
    const viewMatch = manifest.views.find(
      (v) => v.title.toLowerCase() === q || v.id.toLowerCase() === q || v.title.toLowerCase().startsWith(q),
    )
    if (viewMatch) {
      setCapture("")
      void desk.open(viewMatch.id)
      return
    }
    const notesView = manifest.views.find((v) => v.module === "notes")
    if (notesView) {
      setCapture("")
      void desk.open(notesView.id, { args: { capture: text } })
      return
    }
    if (onOpenPalette) {
      onOpenPalette()
      return
    }
    setCapture("")
    void desk.open("surface.requests")
  }

  const savedItems = useMemo(() => {
    const seen = new Set<string>()
    const out = [...saved.pinned, ...saved.bookmarks].filter((it) => {
      const key = `${it.kind}:${it.id}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    return out
  }, [saved.pinned, saved.bookmarks])

  const topWaiting = waitingCards.slice(0, 5)
  const extraWaiting = Math.max(0, waitingCards.length - topWaiting.length)
  const topMarks = marks.slice(0, 5)
  const extraMarks = Math.max(0, marks.length - topMarks.length)
  const topSaved = savedItems.slice(0, 5)
  const topLayouts = layouts.slice(0, 5)

  return (
    <div
      data-slot="start-board"
      data-embedded={embedded ? "true" : "false"}
      className="flex size-full min-h-0 flex-col overflow-y-auto bg-background"
    >
      <div className="flex w-full flex-col gap-4 p-4">
        <form onSubmit={submitCapture} className="flex w-full items-center gap-2" aria-label="Quick capture">
          <Input
            className="flex-1"
            placeholder={`Jump to a view, capture a note, or press ⌘K…`}
            aria-label="Capture or jump to a view"
            value={capture}
            onChange={(e) => setCapture(e.target.value)}
          />
          <Button type="submit" variant="outline" size="default">
            {capture.trim() ? "Go" : "Palette"}
            {!capture.trim() && <Kbd size="xs">⌘K</Kbd>}
          </Button>
        </form>

        <WidgetBoard columns="auto">
          {/* 1. Needs you — first widget on every app; holds the board's single primary action when waiting > 0 */}
          <Widget
            size="md"
            state={cardsState === "ready" && waitingCards.length === 0 ? "empty" : cardsState}
            tone={waitingCards.length > 0 ? "attention" : undefined}
          >
            <WidgetHeader
              icon={<Icon name="inbox" size={14} />}
              iconTone={waitingCards.length > 0 ? "attention" : undefined}
              title="Needs you"
              meta={["Requests", waitingCards.length > 0 ? `${waitingCards.length} waiting` : "All clear"]}
              openLabel="Open Requests"
              onOpen={() => void desk.open("surface.requests")}
            />
            <WidgetBody
              emptyMessage="Nothing is waiting on you."
              emptyActionLabel="Open Requests"
              onEmptyAction={() => void desk.open("surface.requests")}
              errorMessage="Could not load waiting requests."
              onRetry={() => void loadWaiting()}
            >
              <ItemGroup density="dense">
                {topWaiting.map((c) => (
                  <Item
                    key={c.id}
                    as="button"
                    size="dense"
                    onClick={() => void desk.open("surface.requests", { args: { card: c.id } })}
                  >
                    <ItemMedia variant="icon">
                      <Badge
                        bare
                        tone={c.risk === "high" || c.risk === "critical" ? "destructive" : "attention"}
                        aria-hidden="true"
                      />
                    </ItemMedia>
                    <ItemContent>
                      <ItemTitle>{cardTitle(c)}</ItemTitle>
                      <ItemDescription>
                        <MetaLine items={[cardAgent(c), c.kind]} />
                      </ItemDescription>
                    </ItemContent>
                    <ItemTrailing>{requestAge(c.created)}</ItemTrailing>
                  </Item>
                ))}
              </ItemGroup>
            </WidgetBody>
            {waitingCards.length > 0 && (
              <WidgetFooter>
                {extraWaiting > 0 ? (
                  <WidgetMore count={extraWaiting} onClick={() => void desk.open("surface.requests")} />
                ) : (
                  <MetaLine items={["Oldest first"]} />
                )}
                <Button
                  size="sm"
                  onClick={() =>
                    void desk.open("surface.requests", {
                      args: topWaiting[0] ? { card: topWaiting[0].id } : {},
                    })
                  }
                >
                  Review next
                </Button>
              </WidgetFooter>
            )}
          </Widget>

          {/* 2. Open marks */}
          <Widget size="md" state={marksState === "ready" && marks.length === 0 ? "empty" : marksState}>
            <WidgetHeader
              icon={<Icon name="message-square-quote" size={14} />}
              title="Open marks"
              meta={["Marks", marks.length > 0 ? `${marks.length} open` : "None open"]}
              openLabel="Open Marks"
              onOpen={() => void desk.open("surface.marks")}
            />
            <WidgetBody
              emptyMessage="No open marks across your documents."
              emptyActionLabel="Open Marks"
              onEmptyAction={() => void desk.open("surface.marks")}
              errorMessage="Could not load marks."
              onRetry={() => void loadMarks()}
            >
              <ItemGroup density="dense">
                {topMarks.map((m) => (
                  <Item key={m.id} as="button" size="dense" onClick={() => void desk.open("surface.marks")}>
                    <ItemMedia variant="icon">
                      <Badge bare tone="info" aria-hidden="true" />
                    </ItemMedia>
                    <ItemContent>
                      <ItemTitle>{m.body || m.quote || "Mark"}</ItemTitle>
                      <ItemDescription>
                        <MetaLine items={[m.author, m.ref]} />
                      </ItemDescription>
                    </ItemContent>
                    <ItemTrailing>{requestAge(m.created)}</ItemTrailing>
                  </Item>
                ))}
              </ItemGroup>
            </WidgetBody>
            {marks.length > 0 && (
              <WidgetFooter>
                {extraMarks > 0 ? (
                  <WidgetMore count={extraMarks} onClick={() => void desk.open("surface.marks")} />
                ) : (
                  <MetaLine items={[`${marks.length} open`]} />
                )}
                <Button size="sm" variant="outline" onClick={() => void desk.open("surface.marks")}>
                  Review marks
                </Button>
              </WidgetFooter>
            )}
          </Widget>

          {/* 3. Pinned & saved objects */}
          <Widget size="md" state={topSaved.length === 0 ? "empty" : "ready"}>
            <WidgetHeader
              icon={<Icon name="pin" size={14} />}
              title="Pinned & saved"
              meta={["Desk", topSaved.length > 0 ? `${savedItems.length} saved` : "None saved"]}
              openLabel="Open Settings"
              onOpen={() => void desk.open("surface.settings")}
            />
            <WidgetBody emptyMessage="Pin or bookmark any record from its actions menu to keep it within reach.">
              <ItemGroup density="dense">
                {topSaved.map((it) => (
                  <Item
                    key={`${it.kind}:${it.id}`}
                    as="button"
                    size="dense"
                    onClick={() => void openItem({ kind: it.kind, id: it.id })}
                  >
                    <ItemContent>
                      <ItemTitle>{it.title}</ItemTitle>
                      {it.subtitle && (
                        <ItemDescription>
                          <MetaLine items={[it.subtitle]} />
                        </ItemDescription>
                      )}
                    </ItemContent>
                    <ItemTrailing>{it.kind}</ItemTrailing>
                  </Item>
                ))}
              </ItemGroup>
            </WidgetBody>
            {topSaved.length > 0 && (
              <WidgetFooter>
                <MetaLine items={[`${saved.pinned.length} pinned`, `${saved.bookmarks.length} bookmarked`]} />
              </WidgetFooter>
            )}
          </Widget>

          {/* 4. Saved layouts */}
          <Widget size="md" state={!layoutsLoaded ? "loading" : topLayouts.length === 0 ? "empty" : "ready"}>
            <WidgetHeader
              icon={<Icon name="layout-dashboard" size={14} />}
              title="Saved layouts"
              meta={["Workspace", `${layouts.length} saved`]}
              openLabel="Open Layouts"
              onOpen={() => void desk.open("surface.layouts")}
            />
            <WidgetBody
              emptyMessage="Save a window arrangement from Layouts to restore it in one click."
              emptyActionLabel="Open Layouts"
              onEmptyAction={() => void desk.open("surface.layouts")}
            >
              <ItemGroup density="dense">
                {topLayouts.map((l) => (
                  <Item key={l.name} as="button" size="dense" onClick={() => void loadLayout(l.name)}>
                    <ItemContent>
                      <ItemTitle>{l.name}</ItemTitle>
                      {l.about && <ItemDescription>{l.about}</ItemDescription>}
                    </ItemContent>
                    <ItemTrailing>{l.windows?.length ?? 0} win</ItemTrailing>
                  </Item>
                ))}
              </ItemGroup>
            </WidgetBody>
            {topLayouts.length > 0 && (
              <WidgetFooter>
                <MetaLine items={[`${layouts.length} available`]} />
                <Button size="sm" variant="outline" onClick={() => void desk.open("surface.layouts")}>
                  Manage
                </Button>
              </WidgetFooter>
            )}
          </Widget>

          {/* 5. Module-contributed widgets */}
          {moduleWidgets.map((w) => {
            const Cmp = w.component
            return <Cmp key={w.id} desk={desk} />
          })}
        </WidgetBoard>
      </div>
    </div>
  )
}
