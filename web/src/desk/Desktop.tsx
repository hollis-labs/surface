/**
 * The desktop: the registry's AppFrame with the bar, the windows in its content, the agent
 * panel in its side region, and the palette and ADE's overlays over them.
 * Window state comes from the server (./store); this file draws it and turns what the
 * owner does into actions.
 */
import { applyPalette, DEFAULT_PALETTE, resolveThemePalette } from "@hollis-labs/surface-theme"
import React, { Component, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react"
import { AppFrame } from "@/components/ui/app-frame"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { IconButton } from "@/components/ui/icon-button"
import { type WindowInfo, WindowManager, type WindowTree } from "@/components/ui/window-manager"
import { WindowScope } from "@/components/ui/window-scope"
import { AdeAttention, AdeGuide } from "../ade/Overlay"
import { AgentPanel } from "../agent"
import { AccountMenu } from "../auth/AccountMenu"
import { setOpenedFromChat } from "../cards/store"
import { WindowCiteDrawer } from "../cite/record.tsx"
import { Icon, type ModuleWeb, useSetting } from "../sdk"
import { call, getSetting, isConnected, onConnection, setSetting } from "../sdk/runtime"
import { ShellContext } from "../sdk/shell"
import type { CanvasInsets, Desk } from "../sdk/types"
import { AttentionBadge } from "./AttentionBadge"
import { paletteHidden, rootEntries, unplacedGroup } from "./appMenu"
import { useAttention } from "./attention"
import { BarButton } from "./BarButton"
import { ConfirmHost } from "./Confirm"
import { combineCanvasInsets } from "./canvas-insets"
import { clientCommands, jumpTo, runClient } from "./commands"
import { useComposing } from "./composing"
import { DesktopContribution } from "./DesktopContributions"
import { GhostCursor } from "./GhostCursor"
import { InboxBadge } from "./InboxBadge"
import { matches, parseKeys, showKeys } from "./keys"
import { moduleApi } from "./moduleApi"
import { narrowProjection, useNarrow } from "./narrow"
import {
  appMeta,
  DEV_MODE_KEY,
  migrateNavOverride,
  migrateNavSnapshot,
  type NavItemDef,
  type NavTreeNode,
  useAppMenu,
} from "./navGroups"
import { ObjectActionToastHost } from "./ObjectActionsMenu"
import { openingLinkOnBoot } from "./openLink"
import { Palette } from "./Palette"
import { projectActiveModuleTree } from "./project"
import { StartBoard } from "./StartBoard"
import {
  act,
  app,
  type CommandDef,
  closeWindow,
  desk,
  deskState,
  notYetKept,
  runCommand,
  setClientRunner,
  toWin,
  useDeskState,
  viewById,
  windowTabLabel,
} from "./store"
import { ThemePicker } from "./ThemePicker"
import { useTopBar } from "./topBar"
import { WindowBodies } from "./WindowBodies"
import { WindowTabs } from "./WindowTabs"

/** Recursive 3-level navigation menu renderer. */
function NavMenuBranch({ nodes, onSelectItem }: { nodes: NavTreeNode[]; onSelectItem: (item: NavItemDef) => void }) {
  return (
    <>
      {nodes.map((group) => (
        <DropdownMenuSub key={group.id}>
          <DropdownMenuSubTrigger>
            <Icon name={group.icon ?? "folder"} size={15} />
            <span>{group.title}</span>
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="min-w-56">
            {group.items.map((item) => (
              <DropdownMenuItem key={item.id} onClick={() => onSelectItem(item)}>
                <Icon name={item.icon ?? "app-window"} size={15} />
                <span>{item.title}</span>
              </DropdownMenuItem>
            ))}
            {group.items.length > 0 && group.subgroups.length > 0 && <DropdownMenuSeparator />}
            {group.subgroups.length > 0 && <NavMenuBranch nodes={group.subgroups} onSelectItem={onSelectItem} />}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      ))}
    </>
  )
}

/** Whether this page load has looked at the desk for the app's home yet (once per load, not per mount). */
let homeChecked = false

export interface DesktopProps {
  shell?: "desktop" | "single"
  /** The views compiled into this app's page, by module id. */
  modules: Record<string, ModuleWeb>
}

export function Desktop({ modules, shell }: DesktopProps) {
  const single = shell === "single"
  const [headerToolbar, setHeaderToolbar] = useState<HTMLDivElement | null>(null)
  const state = useDeskState()
  const manifest = app()
  const [palette, setPalette] = useState(false)
  const [menu, setMenu] = useState(false)
  const [barToolbar, setToolbar] = useState<HTMLDivElement | null>(null)
  const toolbar = headerToolbar ?? barToolbar
  const [canvas, setCanvas] = useState<HTMLDivElement | null>(null)
  const [reservations, setReservations] = useState<Record<string, CanvasInsets>>({})
  const reserve = useCallback((id: string, insets: CanvasInsets | null) => {
    setReservations((prev) => {
      const next = { ...prev }
      if (insets) next[id] = insets
      else delete next[id]
      return next
    })
  }, [])
  const insets = combineCanvasInsets(Object.values(reservations))
  // A phone or a slim window: one window at a time, with a switcher in the bar (narrow.ts).
  const narrow = useNarrow()
  const [agentOpen, setAgentOpen] = useState(() => {
    // Sidebars start hidden; the agent panel opens when the person opens it, and stays as they left it.
    try {
      return localStorage.getItem("surface.agent.open") === "1"
    } catch {
      return false
    }
  })
  const [up, setUp] = useState(isConnected())
  const topBar = useTopBar(narrow || single)
  const attention = useAttention()
  const needsYou = attention.counts.needs_you ?? attention.items.filter((i) => i.state === "needs_you").length
  const gap = (useSetting<number>("surface.gap") ?? 6) as number
  useAnswerSeen(agentOpen)
  const paletteId = (useSetting<string>("surface.palette") ?? DEFAULT_PALETTE.id) as string
  const typeStyle = (useSetting<string>("surface.type") ?? "mixed") === "mono" ? "mono" : "mixed"
  const panelWidth = (useSetting<number>("surface.agent_panel_width") ?? 420) as number

  useEffect(() => {
    setUp(isConnected())
    return onConnection(setUp)
  }, [])

  // The palette and the type style are live settings: changing one redraws the desk at once, with no
  // reload. "system" tracks prefers-color-scheme between Surface Dark and Surface Light.
  useEffect(() => {
    const mq =
      typeof window !== "undefined" && window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null
    const apply = () => {
      applyPalette(resolveThemePalette(paletteId, mq ? mq.matches : true), document.documentElement, typeStyle)
    }
    apply()
    if (paletteId !== "system" || !mq) return
    mq.addEventListener("change", apply)
    return () => mq.removeEventListener("change", apply)
  }, [paletteId, typeStyle])

  useEffect(() => {
    document.title = manifest.title
  }, [manifest.title])

  const toggleAgent = useCallback((open?: boolean) => {
    setAgentOpen((was) => {
      const next = open ?? !was
      localStorage.setItem("surface.agent.open", next ? "1" : "0")
      return next
    })
  }, [])

  // The page's own commands (palette, panels) run here; the rest go to the server.
  const ui = useMemo(
    () => ({
      togglePalette: (o?: boolean) => setPalette((p) => o ?? !p),
      toggleAgent,
      toggleMenu: () => setMenu((m) => !m),
      toggleBar: topBar.toggle,
    }),
    [toggleAgent, topBar.toggle],
  )
  useEffect(() => {
    setClientRunner((id, args) => runClient(id, ui, args))
  }, [ui])

  const commands: CommandDef[] = useMemo(() => [...clientCommands, ...manifest.commands], [manifest.commands])

  // Shortcuts. A command's keys run it wherever the keyboard is, except plain typing keys.
  useEffect(() => {
    const chords = commands.flatMap((c) => {
      const chord = c.keys ? parseKeys(c.keys) : null
      return chord ? [{ chord, id: c.id }] : []
    })
    const onKey = (e: KeyboardEvent) => {
      // An element that keeps some chords for itself (a Markdown editor's ⌘K) says so in
      // data-keys-own; inside it those chords are its, not the page's.
      const own = (e.target as Element | null)?.closest?.("[data-keys-own]")?.getAttribute("data-keys-own")
      const kept = own ? own.split(/\s+/).flatMap((k) => parseKeys(k) ?? []) : []
      if (kept.some((c) => matches(c, e))) return
      for (const { chord, id } of chords) {
        if (matches(chord, e)) {
          e.preventDefault()
          e.stopPropagation()
          void runCommand(id).catch((err) => console.warn("command failed", id, err))
          return
        }
      }
    }
    window.addEventListener("keydown", onKey, true)
    return () => window.removeEventListener("keydown", onKey, true)
  }, [commands])

  const windows: WindowInfo[] = useMemo(
    () =>
      state.wins.map((w) => ({
        id: w.id,
        title: w.title,
        dirty: w.dirty,
        icon: <Icon name={viewById(w.view)?.icon} size={13} />,
        // A delegate's window the owner has not made theirs: who opened it, and Keep (rule 4).
        badge: notYetKept(w) ? (
          <span
            className="text-muted-foreground"
            title={`Opened by the ${w.opened_by}${w.reason ? `: ${w.reason}` : ""}`}
          >
            <Icon name="bot" size={11} />
          </span>
        ) : undefined,
        actions:
          notYetKept(w) || w.held ? (
            <>
              {w.held && (
                <>
                  <span
                    className="text-warning"
                    title={`The ${w.held.by} wants to change what this shows${w.held.title ? ` (${w.held.title})` : ""}. It waits until you are done here.`}
                  >
                    <Icon name="git-pull-request-arrow" size={12} />
                  </span>
                  <Button
                    variant="ghost"
                    size="xs"
                    title="Apply the waiting change now"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation()
                      void act({ type: "held", id: w.id, do: "apply" })
                    }}
                  >
                    Apply
                  </Button>
                  <Button
                    variant="ghost"
                    size="xs"
                    title="Drop the waiting change"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation()
                      void act({ type: "held", id: w.id, do: "drop" })
                    }}
                  >
                    Drop
                  </Button>
                </>
              )}
              {notYetKept(w) && (
                <Button
                  variant="ghost"
                  size="xs"
                  title="Keep this window: it is yours, and the agent will not close it"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation()
                    void act({ type: "keep", id: w.id })
                  }}
                >
                  Keep
                </Button>
              )}
            </>
          ) : undefined,
      })),
    [state.wins],
  )
  const { projectedTree, visibleIds, backgroundIds } = useMemo(
    () =>
      narrow || single
        ? narrowProjection(state.wins, state.focus)
        : projectActiveModuleTree(state.tree, state.wins, state.focus, state.layout, (view) => viewById(view)?.tiling),
    [narrow, single, state.tree, state.wins, state.focus, state.layout],
  )
  const visibleWindows = useMemo(() => windows.filter((w) => visibleIds.has(w.id)), [windows, visibleIds])

  // The owner dragged, split, tabbed, floated or resized within the active module: re-attach
  // background module windows so the server's state keeps them alive for module switching & trail return.
  const arrange = useCallback(
    (nextTree: WindowTree, focus: string | undefined, grabbed?: string) => {
      // Narrow: the one window shown is not an arrangement to save; only a change of focus counts.
      if (narrow || single) {
        return focus && focus !== state.focus ? act({ type: "focus", id: focus }) : Promise.resolve(undefined)
      }
      if (backgroundIds.length === 0) {
        return act({ type: "tree", tree: nextTree, focus, id: grabbed })
      }
      const bgStacks = backgroundIds.map((id) => ({
        type: "stack" as const,
        id: `stack-bg-${id}`,
        weight: 20,
        wins: [id],
        selected: 0,
      }))
      const mergedRoot: WindowTree["root"] = {
        type: "row",
        children: [...(nextTree.root.children ?? []), ...bgStacks],
      }
      const fullTree: WindowTree = nextTree.floats?.length
        ? { root: mergedRoot, floats: nextTree.floats }
        : { root: mergedRoot }
      return act({ type: "tree", tree: fullTree, focus, id: grabbed })
    },
    [backgroundIds, narrow, single, state.focus],
  )
  const devMode = useSetting<boolean>(DEV_MODE_KEY) === true
  const navMenu = useAppMenu(manifest.views)
  // In developer mode, a declared menu's unplaced views follow in a last group, so the app's author sees them.
  const unplaced = devMode ? unplacedGroup(navMenu.unplaced) : null
  const navRoots = [
    ...rootEntries(navMenu.top, navMenu.tree),
    ...(unplaced ? [{ kind: "group" as const, group: unplaced }] : []),
  ]
  // The palette offers what the menu does: a developer-only view's Open command, and the commands of a
  // module whose views are all developer-only, only in developer mode.
  const paletteCommands = useMemo(() => {
    const hide = paletteHidden(commands, manifest.views, appMeta(), devMode)
    return hide.size ? commands.filter((c) => !hide.has(c.id)) : commands
  }, [commands, devMode, manifest.views])
  // An arrangement this browser kept before the server stored it goes to the server, once; one an
  // older editor saved as a whole snapshot is saved again as the person's changes only.
  useEffect(() => {
    void migrateNavOverride().then(() => migrateNavSnapshot(manifest.views))
  }, [manifest.views])
  // The app's home opens on a desk that starts empty: once per page load, when the server's first state
  // arrives, unless the page was opened on a link to one item.
  const home = appMeta()?.home
  useEffect(() => {
    if (homeChecked || state.rev < 0) return
    homeChecked = true
    // A page opened on a link to one item (/o/…) shows that item, not the home.
    if (home && state.wins.length === 0 && !openingLinkOnBoot() && viewById(home)) void desk.open(home)
  }, [home, state.rev, state.wins.length])
  const handleNavSelect = useCallback((item: NavItemDef) => {
    if (item.onSelect) {
      item.onSelect()
      return
    }
    if (item.viewId) {
      if (item.viewId === "surface.cards") {
        setOpenedFromChat(false)
        void desk.open(item.viewId, { args: { manual: true } })
        return
      }
      void desk.open(item.viewId)
      return
    }
    if (item.commandId) {
      void runCommand(item.commandId)
    }
  }, [])
  const hasInbox = manifest.views.some((v) => v.id === "inbox" && v.module === "inbox")
  const hasChat = manifest.views.some((v) => v.id === "chat" && v.module === "chat")
  const focusedChat = state.wins.find((w) => w.id === state.focus && w.view === "chat")
  const chatInFront = Boolean(focusedChat)
  const tiled = state.layout === "tile"

  const appMenu = (onNavigate?: () => void) => {
    const open = (view: string, args?: Record<string, unknown>) => {
      onNavigate?.()
      void desk.open(view, args ? { args } : undefined)
    }
    const select = (item: NavItemDef) => {
      onNavigate?.()
      handleNavSelect(item)
    }
    return (
      <DropdownMenu open={menu} onOpenChange={setMenu}>
        <DropdownMenuTrigger
          render={
            <IconButton
              variant="chrome-icon"
              size="icon-xs"
              className="min-w-6"
              label="Menu"
              tooltipSide="bottom"
              icon={<Icon name="layout-grid" size={15} />}
            />
          }
        />
        <DropdownMenuContent className="min-w-60" sideOffset={8}>
          {appMeta()?.menu?.showViewDirectory && (
            <DropdownMenuSub>
              <DropdownMenuSubTrigger>All views</DropdownMenuSubTrigger>
              <DropdownMenuSubContent>
                {[...manifest.views]
                  .sort((a, b) => a.title.localeCompare(b.title))
                  .map((view) => (
                    <DropdownMenuItem key={view.id} onClick={() => open(view.id)}>
                      <Icon name={view.icon || "app-window"} size={15} />
                      {view.title}
                    </DropdownMenuItem>
                  ))}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          )}
          {navMenu.home && (
            <>
              <DropdownMenuItem onClick={() => navMenu.home && open(navMenu.home.view)}>
                <Icon name="house" size={15} />
                <span>{navMenu.home.title}</span>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
            </>
          )}
          {navRoots.map((entry) =>
            entry.kind === "group" ? (
              <NavMenuBranch key={entry.group.id} nodes={[entry.group]} onSelectItem={select} />
            ) : (
              <DropdownMenuItem key={entry.item.id} onClick={() => select(entry.item)}>
                <Icon name={entry.item.icon ?? "app-window"} size={15} />
                <span>{entry.item.title}</span>
              </DropdownMenuItem>
            ),
          )}
          <DropdownMenuSeparator />
          {navMenu.pins.map((pin) => (
            <DropdownMenuItem key={pin.view} onClick={() => open(pin.view, pin.args)}>
              <Icon name={pin.icon} size={15} />
              <span>{pin.label}</span>
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => open("surface.settings", { section: "navigation" })}>
            <Icon name="folder-tree" size={15} />
            <span>Organize Menu…</span>
          </DropdownMenuItem>
          {navMenu.fixed.includes("surface.settings") && (
            <DropdownMenuItem onClick={() => open("surface.settings")}>
              <Icon name="settings" size={15} />
              <span>Settings</span>
            </DropdownMenuItem>
          )}
          {!single && navMenu.fixed.includes("surface.layouts") && (
            <DropdownMenuItem onClick={() => void desk.open("surface.layouts")}>
              <Icon name="layout-dashboard" size={15} />
              <span>Layouts</span>
              {state.active && <DropdownMenuShortcut>{state.active}</DropdownMenuShortcut>}
            </DropdownMenuItem>
          )}
          {!single && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => void runCommand("layout.toggle")}>
                <Icon name={tiled ? "app-window" : "columns-2"} size={15} />
                <span>{tiled ? "Float windows" : "Tile windows"}</span>
                <DropdownMenuShortcut>⌃⌥T</DropdownMenuShortcut>
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    )
  }

  const bar = (
    <>
      <div className="flex h-full min-w-0 flex-1 items-center gap-0.5">
        {appMenu()}
        {!narrow && !single && <ThemePicker />}
        {narrow || single ? <WindowSwitcher /> : <WindowTabs />}
      </div>

      <div className="flex h-full shrink-0 items-center gap-0.5">
        <BarButton icon="search" label="Command palette" keys={showKeys("cmd+k")} onClick={() => setPalette(true)} />

        <AttentionBadge ui={ui} />

        {hasInbox && <InboxBadge />}

        {!single && !narrow && state.active && (
          <BarButton
            icon="layout-dashboard"
            label={`Saved layout in use: ${state.active}. Open Layouts.`}
            tip="The saved layout in use"
            onClick={() => void desk.open("surface.layouts")}
          >
            <span>{state.active}</span>
          </BarButton>
        )}

        {!single && !narrow && state.mode && (
          <Badge size="xs" variant="secondary" title="Your mode" aria-label={`Your mode: ${state.mode}`}>
            {state.mode}
          </Badge>
        )}

        {!single && !narrow && (
          <BarButton
            icon={tiled ? "columns-2" : "app-window"}
            label={tiled ? "Windows are tiled. Switch to floating." : "Windows float. Switch to tiling."}
            tip={tiled ? "Tiling: switch to floating" : "Floating: switch to tiling"}
            keys="⌃⌥T"
            onClick={() => void runCommand("layout.toggle")}
          />
        )}

        <AccountMenu />

        <BarButton
          icon="bot"
          label="Agent panel"
          keys={showKeys("cmd+j")}
          on={agentOpen}
          pressed={agentOpen}
          onClick={() => toggleAgent()}
        />

        <div ref={setToolbar} className="contents" />

        {hasChat && (
          <BarButton
            icon="messages-square"
            label={chatInFront ? "Close Agent chat" : "Open Agent chat"}
            tip={chatInFront ? "Close Agent chat" : "Agent chat"}
            on={chatInFront}
            pressed={chatInFront}
            onClick={() => {
              if (focusedChat) void closeWindow(focusedChat.id)
              else void desk.open("chat")
            }}
          />
        )}

        <span
          role="img"
          aria-label={up ? "Connected" : "Reconnecting"}
          className={`mx-1 size-1.5 rounded-full ${up ? "bg-success" : "bg-warning"}`}
          title={up ? "Connected" : "Reconnecting…"}
        />
      </div>
    </>
  )

  // Hidden activities detach effects, including any beforeunload handler in a view.
  const unsaved = single && state.wins.some((w) => w.dirty)
  useEffect(() => {
    if (!unsaved) return
    const protect = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener("beforeunload", protect)
    return () => window.removeEventListener("beforeunload", protect)
  }, [unsaved])

  const closeAgent = single ? () => toggleAgent(false) : undefined
  const shellSlots = single
    ? {
        toolbar: setHeaderToolbar,
        indicators: (
          <>
            {attention.items.length > 0 && <AttentionBadge ui={ui} />}
            {hasInbox && <InboxBadge />}
            {!up && <span role="status" title="Reconnecting…" className="size-1.5 rounded-full bg-warning" />}
          </>
        ),
        account: (onNavigate?: () => void) => (
          <div
            className="flex w-full flex-col items-center gap-2 border-t border-border pt-3"
            data-slot="shell-account"
          >
            {windows.length > 1 && <WindowSwitcher onNavigate={onNavigate} />}
            {visibleWindows[0]?.actions}
            <div className="flex items-center justify-center gap-2">
              {appMenu(onNavigate)}
              <BarButton
                icon="search"
                label="Command palette"
                keys={showKeys("cmd+k")}
                onClick={() => {
                  onNavigate?.()
                  setPalette(true)
                }}
              />
              <BarButton
                icon="bell"
                label="Notifications"
                onClick={() => {
                  onNavigate?.()
                  void desk.open("surface.requests")
                }}
              />
              <div className="mx-1 h-5 border-l border-border" />
              <ThemePicker />
              <BarButton
                icon="settings"
                label="Settings"
                onClick={() => {
                  onNavigate?.()
                  void desk.open("surface.settings")
                }}
              />
              <AccountMenu />
            </div>
          </div>
        ),
      }
    : null
  return (
    <>
      <AppFrame
        showBar={!headerToolbar}
        className="fixed inset-0 "
        data-layout={state.layout}
        bar={bar}
        barFloating={topBar.floating}
        barShown={topBar.shown}
        side={narrow ? undefined : <PanelComposer onClose={closeAgent} />}
        showSide={agentOpen && !narrow}
        sideSize={panelWidth}
        onSideResize={keepPanelWidth}
      >
        {/* Narrow: the agent panel takes the whole canvas while it is open. */}
        {narrow && agentOpen && (
          <div className="absolute inset-0 z-10 flex flex-col bg-background">
            <PanelComposer onClose={closeAgent} />
          </div>
        )}
        {/* isolate: the windows' stacking order stays inside the canvas, under the bar and the overlays. */}
        <div
          ref={setCanvas}
          inert={single && narrow && agentOpen}
          data-slot="desktop-canvas"
          className="relative isolate size-full overflow-hidden bg-desk transition-[padding] duration-150"
          style={
            {
              "--window-gap": `${gap}px`,
              paddingTop: insets.top,
              paddingRight: insets.right,
              paddingBottom: insets.bottom,
              paddingLeft: insets.left,
            } as React.CSSProperties
          }
        >
          <DeskBoundary rev={state.rev} onReset={() => act({ type: "layout", layout: state.layout })}>
            {single && windows.length > 0 ? (
              <ShellContext.Provider value={shellSlots}>
                {windows.map(({ id }) => (
                  <SingleWindow key={id} active={visibleIds.has(id)}>
                    <WindowBody id={id} modules={modules} viewDesk={singleDesk} />
                  </SingleWindow>
                ))}
              </ShellContext.Provider>
            ) : (
              <WindowBodies
                windows={windows}
                render={(id, host) => <WindowBody id={id} modules={modules} host={host} />}
              >
                {(slot) => (
                  <WindowManager
                    tree={projectedTree}
                    windows={visibleWindows}
                    focus={state.focus}
                    onArrange={arrange}
                    onClose={(id) => void closeWindow(id)}
                    empty={<StartBoard desk={desk} onOpenPalette={() => setPalette(true)} embedded />}
                  >
                    {slot}
                  </WindowManager>
                )}
              </WindowBodies>
            )}
          </DeskBoundary>
          {toolbar &&
            canvas &&
            Object.entries(modules)
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([id, mod]) =>
                mod.desktop ? (
                  <DesktopContribution
                    key={id}
                    id={id}
                    component={mod.desktop}
                    toolbar={toolbar}
                    canvas={canvas}
                    narrow={narrow}
                    reserve={reserve}
                  />
                ) : null,
              )}
        </div>
        <AdeGuide />
        <GhostCursor />
      </AppFrame>
      {/* The bar is out of sight (surface.top_bar auto or hide). In auto, the top edge brings it
          back. In both, a line along the edge says something is waiting for an answer: the bar's
          attention badge cannot be seen, and cmd+. still jumps to it. */}
      {topBar.floating && !topBar.shown && (
        <>
          {topBar.mode === "auto" && (
            <div
              data-slot="bar-edge"
              className="fixed inset-x-0 top-0 z-40 h-1.5"
              onPointerEnter={topBar.enter}
              onPointerLeave={(e) => {
                // Out through the top of the page: not on the way to the bar.
                if (e.clientY <= 0) topBar.cancel()
              }}
            />
          )}
          {needsYou > 0 && (
            <Button
              variant="ghost"
              size="xs"
              aria-label={`${needsYou} waiting for your answer. Jump to the first.`}
              onClick={() => attention.items[0] && void jumpTo(attention.items[0], ui)}
              className="group/attention-edge fixed inset-x-0 top-0 z-40 h-0.5 min-h-0 p-0 bg-primary hover:bg-primary focus-visible:inset-x-auto focus-visible:top-1 focus-visible:right-2 focus-visible:h-6 focus-visible:px-2 focus-visible:text-primary-foreground"
            >
              <span className="sr-only group-focus-visible/attention-edge:not-sr-only">{needsYou} for you (⌘.)</span>
            </Button>
          )}
        </>
      )}
      <AdeAttention />
      <Palette open={palette} onOpenChange={setPalette} commands={paletteCommands} />
      <ConfirmHost />
      <ObjectActionToastHost />
    </>
  )
}

/** The agent panel, reporting the owner's unsent input in its composer (rule 7). */
function PanelComposer({ onClose }: { onClose?: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  useComposing(ref, "")
  return (
    <div ref={ref} className="contents">
      <AgentPanel desk={desk} title="Agent" onClose={onClose} />
    </div>
  )
}

/** The agent's answer counts as seen (attention subject "agent") when it waits while the panel is
 * open and the page has the focus: as it finishes in front of the owner, or when they open the
 * panel or come back to the page afterwards. */
function useAnswerSeen(panelOpen: boolean) {
  const a = useAttention()
  const [focused, setFocused] = useState(() => document.hasFocus())
  useEffect(() => {
    const on = () => setFocused(true)
    const off = () => setFocused(false)
    window.addEventListener("focus", on)
    window.addEventListener("blur", off)
    return () => {
      window.removeEventListener("focus", on)
      window.removeEventListener("blur", off)
    }
  }, [])
  const waiting = a.items.find((i) => i.subject === "agent" && i.state === "unseen")
  useEffect(() => {
    if (waiting && panelOpen && focused) void call("POST", "/api/attend/seen", { subject: "agent" }).catch(() => {})
  }, [waiting, panelOpen, focused])
}

/** The agent panel's width is a live setting: a drag is kept once it stops. */
let widthTimer: ReturnType<typeof setTimeout> | undefined
function keepPanelWidth(px: number) {
  clearTimeout(widthTimer)
  widthTimer = setTimeout(() => {
    if (px > 0 && px !== getSetting("surface.agent_panel_width"))
      void setSetting("surface.agent_panel_width", px).catch(() => {})
  }, 400)
}

/** Keep local drafts across a visit to another view. Activity pauses the background
 * view's effects and detaches its toolbar ref. Older React hosts can still switch views. */
function SingleWindow({ active, children }: { active: boolean; children: ReactNode }) {
  if (!React.Activity) return active ? children : null
  return <React.Activity mode={active ? "visible" : "hidden"}>{children}</React.Activity>
}

// A view cleaning up on suspension is still open. A confirmed save can
// settle while hidden, but cleanup must never release close protection.
const singleDesk: Desk = {
  ...desk,
  setDirty(id, dirty, options) {
    const state = deskState()
    if (!dirty && !options?.afterSave && !narrowProjection(state.wins, state.focus).visibleIds.has(id)) return
    desk.setDirty(id, dirty)
  },
}

/** One window's body: the view it shows, handed its window, the desk and its module's API. */
function WindowBody({
  id,
  modules,
  viewDesk = desk,
  host,
}: {
  id: string
  modules: Record<string, ModuleWeb>
  viewDesk?: Desk
  host?: HTMLElement
}) {
  // An effect cleaning up on suspension cannot clear an open window's draft.
  const windowDesk = useMemo<Desk>(
    () =>
      host
        ? {
            ...viewDesk,
            setDirty(id, dirty, options) {
              if (dirty || options?.afterSave || host.isConnected) viewDesk.setDirty(id, dirty, options)
            },
          }
        : viewDesk,
    [host, viewDesk],
  )
  const state = useDeskState()
  const win = state.wins.find((w) => w.id === id)
  const focused = state.focus === id
  const view = win ? viewById(win.view) : undefined
  // The current manifest owns route binding, including compatibility views restored
  // from layouts whose stored module field predates an ownership move.
  const module = view?.module ?? win?.module ?? ""
  const api = useMemo(() => moduleApi(module), [module])
  const pub = useMemo(() => (win ? toWin(win, focused ? win.id : "") : null), [win, focused])
  const body = useRef<HTMLDivElement>(null)
  const [container, setContainer] = useState<HTMLDivElement | null>(null)
  const bindBody = useCallback((node: HTMLDivElement | null) => {
    body.current = node
    // A suspended work area reuses this element and its WindowScope on return.
    if (node) setContainer(node)
  }, [])
  useComposing(body, id)
  if (!win || !pub) return null
  const Cmp = view ? modules[view.module]?.views[view.render.entry] : undefined
  return (
    <div
      className="relative size-full min-h-0 overflow-auto data-[bare=true]:flex data-[bare=true]:flex-col data-[bare=true]:overflow-hidden"
      ref={bindBody}
      data-bare={!!view?.bare}
      data-window={win.id}
    >
      <WindowScope container={container}>
        {container && (
          <>
            <Boundary key={win.view}>
              {Cmp ? (
                <Cmp win={pub} desk={windowDesk} api={api} />
              ) : (
                <p className="p-4 text-muted-foreground">
                  This app's page was built without the view “{win.view}”. Rebuild the page with the module's web entry.
                </p>
              )}
            </Boundary>
            <WindowCiteDrawer windowId={win.id} />
          </>
        )}
      </WindowScope>
    </div>
  )
}

/** A view that throws takes down its own window's body, not the desk. */
class Boundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  render() {
    if (this.state.error) {
      return (
        <div className="flex flex-col items-start gap-3 p-4">
          <p>This window failed to draw.</p>
          <pre className="type-identifier whitespace-pre-wrap text-destructive type-chrome">
            {this.state.error.message}
          </pre>
          <Button variant="outline" size="sm" onClick={() => this.setState({ error: null })}>
            Try again
          </Button>
        </div>
      )
    }
    return this.props.children
  }
}

/**
 * An arrangement the window manager cannot draw takes down the tiling, not the page: the bar
 * and the agent stay, and the owner can lay the windows out again from scratch. A new desk
 * state (another client, the agent, a reset) clears it and tries again.
 */
class DeskBoundary extends Component<
  { rev: number; onReset: () => unknown; children: ReactNode },
  { error: Error | null; rev: number }
> {
  state = { error: null as Error | null, rev: this.props.rev }
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  static getDerivedStateFromProps(props: { rev: number }, state: { error: Error | null; rev: number }) {
    return props.rev !== state.rev ? { error: null, rev: props.rev } : null
  }
  render() {
    if (this.state.error) {
      return (
        <Empty className="size-full" role="alert">
          <EmptyHeader>
            <EmptyTitle>The windows could not be arranged</EmptyTitle>
            <EmptyDescription>
              The saved arrangement could not be drawn. Your windows are still open. Reset the arrangement to lay them
              out again.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button variant="outline" size="sm" onClick={() => void this.props.onReset()}>
              Reset arrangement
            </Button>
            <pre className="type-identifier whitespace-pre-wrap text-muted-foreground">{this.state.error.message}</pre>
          </EmptyContent>
        </Empty>
      )
    }
    return this.props.children
  }
}

/** The narrow desk's window switcher: the window shown, and the others to switch to. */
function WindowSwitcher({ onNavigate }: { onNavigate?: () => void }) {
  const state = useDeskState()
  const shown = state.wins.find((w) => w.id === state.focus) ?? state.wins[state.wins.length - 1]
  if (!shown) return null
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="xs"
            className="ml-1  min-w-0 max-w-56 shrink gap-1.5   text-foreground hover:bg-accent"
            title="Windows"
            aria-label={`Window: ${windowTabLabel(shown)}. Switch windows`}
          >
            <Icon name={viewById(shown.view)?.icon} size={13} className="text-primary" />
            <span className="truncate">{shown.dirty ? `● ${windowTabLabel(shown)}` : windowTabLabel(shown)}</span>
            {state.wins.length > 1 && <span className="text-muted-foreground">{state.wins.length}</span>}
            <Icon name="chevron-down" size={12} className="text-muted-foreground" />
          </Button>
        }
      />
      <DropdownMenuContent className="min-w-56 max-w-[calc(100vw-1rem)]" sideOffset={8} align="start">
        {state.wins.map((w) => (
          <DropdownMenuItem
            key={w.id}
            onClick={() => {
              onNavigate?.()
              void act({ type: "focus", id: w.id })
            }}
          >
            <Icon name={viewById(w.view)?.icon} size={15} />
            <span className="truncate">{w.dirty ? `● ${windowTabLabel(w)}` : windowTabLabel(w)}</span>
            {w.id === shown.id && <Icon name="check" size={14} className="ml-auto" />}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onClick={() => {
            onNavigate?.()
            void closeWindow(shown.id)
          }}
        >
          <Icon name="x" size={15} />
          <span>Close {windowTabLabel(shown)}</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
