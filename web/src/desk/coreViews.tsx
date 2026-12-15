/**
 * The core's own windows: Settings, Layouts, Marks and Cards. They are views like any module's.
 * The Components window (surface/gallery) is separate (../gallery) because it draws every
 * registry component, and an app outside this repository installs only the ones it uses.
 */
import { useCallback, useEffect, useMemo, useState } from "react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardTitle } from "@/components/ui/card"
import { Dialog, DialogBody, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { FootLine, FootLineCounts } from "@/components/ui/foot-line"
import { IconButton } from "@/components/ui/icon-button"
import { Identifier } from "@/components/ui/identifier"
import { Input } from "@/components/ui/input"
import { Item, ItemContent, ItemDescription, ItemMedia, ItemTitle } from "@/components/ui/item"
import { SectionLabel } from "@/components/ui/section-label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Sidebar, SidebarBody, SidebarLayout, SidebarToggle } from "@/components/ui/sidebar"
import { Switch } from "@/components/ui/switch"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { ViewHeader } from "@/components/ui/view-header"
import { ActivityTimelineWindow } from "../agent/ActivityTimeline"
import { AgentBindings } from "../agent/AgentBindings"
import { useAccount } from "../auth/gate"
import { KeysDialog } from "../auth/KeysDialog"
import { CardsWindow } from "../cards/views"
import { CiteRecordView } from "../cite/record.tsx"
import { openCiteDrawer } from "../cite/store.ts"
import { CiteText } from "../cite/ui.tsx"
import {
  Icon,
  type Mark,
  type ModuleWeb,
  replyMark,
  resolveMark,
  useEvent,
  useSidebarState,
  type ViewProps,
} from "../sdk"
import { type SavedObjectItem, toggleObjectBookmark, toggleObjectPin, useSavedObjects } from "../sdk/objectActions"
import { allSettings, call, loadSettings, type SettingEntry, setSetting } from "../sdk/runtime"
import { groupLabels, withGroupChange, withItemChange } from "./appMenu"
import { BuildEvidence } from "./BuildEvidence"
import { ContextInspector } from "./ContextInspector"
import {
  MAX_NAV_DEPTH,
  type NavConfigOverride,
  type NavItemDef,
  type NavTreeNode,
  readNavOverride,
  resolveAppBaseMenu,
  saveNavChanges,
  saveNavOverride,
  TOP_LEVEL,
  useAppMenu,
  useNavModel,
} from "./navGroups"
import { ObjectActionsMenu } from "./ObjectActionsMenu"
import { PlacesSettings } from "./PlacesSettings"
import { RequestsWindow } from "./RequestsWindow"
import { ServiceConnections } from "./ServiceConnections"
import { StartBoard } from "./StartBoard"
import { app, deleteLayout, deskState, type LayoutDef, listLayouts, loadLayout, saveLayout } from "./store"

type SettingsSectionId =
  | "appearance"
  | "workspace"
  | "places"
  | "navigation"
  | "agent"
  | "connections"
  | "modules"
  | "changed"

const SETTINGS_SECTIONS: { id: SettingsSectionId; label: string; icon: string; subtitle: string }[] = [
  {
    id: "appearance",
    label: "Appearance & Theme",
    icon: "palette",
    subtitle: "Color theme, dark/light polarity, typography, and window spacing.",
  },
  {
    id: "workspace",
    label: "Workspace & Windows",
    icon: "layout-grid",
    subtitle: "Module window behavior, agent rail sizing, and safety prompts.",
  },
  {
    id: "places",
    label: "Places",
    icon: "folder",
    subtitle: "Shared local and SSH remote folders available across modules.",
  },
  {
    id: "navigation",
    label: "Navigation & Menu",
    icon: "folder-tree",
    subtitle: "Organize menu groups up to 3 levels deep, reorder modules, and customize navigation.",
  },
  {
    id: "agent",
    label: "Agent & Context",
    icon: "bot",
    subtitle: "Context selector mode, card placement, wizard pagination, and developer inspector.",
  },
  {
    id: "connections",
    label: "Integrations",
    icon: "cable",
    subtitle: "Personal API keys, service connections and workspace integrations.",
  },
  {
    id: "modules",
    label: "Module Preferences",
    icon: "boxes",
    subtitle: "Per-module defaults for Files, Notes, Terminal, Work, Registry, and Operations.",
  },
]

const APPEARANCE_KEYS = new Set([
  "surface.palette",
  "surface.theme",
  "surface.type",
  "surface.gap",
  "surface.mode",
  "surface.typography",
])
const WORKSPACE_KEYS = new Set([
  "surface.agent_panel_width",
  "surface.confirm_close_dirty",
  "surface.window_tabs",
  "surface.top_bar",
  "surface.agent_width",
  "surface.confirm_close",
])
const AGENT_KEYS = new Set([
  "surface.agent_selector",
  "surface.agent_trace",
  "surface.developer_mode",
  "surface.card_display",
  "surface.card_window_slots",
  "surface.card_page_size",
  "surface.context_mode",
  "surface.context_trace",
  "surface.cards_target",
  "surface.cards_slots",
  "surface.wizard_page_size",
  "surface.dev_mode",
])

// Older modules predate the section field. Keep their transport families together,
// including authentication and routing options that do not contain "url" or "token".
const legacyIntegrationKeys = new Set([
  "surface.cite_config_file",
  "surface.this_machine",
  "approvals.key_file",
  "usage.key_file",
  "files.remotes",
  "frag.delivery",
  "design.repo",
  "design.base_branch",
  "design.designer_urn",
  "design.sender_urn",
  "assist.addresses",
  "inbox.addresses",
  "ops.sender_address",
  "tether.agent_address",
  "tether.author",
])

function settingSection(entry: SettingEntry): string {
  if (entry.section?.trim()) return entry.section.trim()
  const integration =
    legacyIntegrationKeys.has(entry.full_key) ||
    /^(pipeline|provider|bus|gatecrasher|tether|caster|tesseract|torque)(_|$)/.test(entry.key) ||
    /(^|_)(token|url|command|args)(_|$)/.test(entry.key)
  return integration ? "Integrations" : "General"
}

function SettingControl({
  entry,
  onChange,
  onReset,
  compact = false,
  inDialog = false,
}: {
  entry: SettingEntry
  onChange: (entry: SettingEntry, value: unknown) => void
  onReset: (entry: SettingEntry) => void
  compact?: boolean
  inDialog?: boolean
}) {
  const isShortEnum = entry.type === "enum" && (entry.options?.length ?? 0) > 0 && (entry.options?.length ?? 0) <= 3
  const frame =
    entry.set && inDialog
      ? "rounded-md border border-border-raised border-l-2 border-l-primary bg-secondary px-3"
      : `border-b border-border last:border-b-0 ${entry.set ? "rounded-md border-l-2 border-l-primary bg-muted/40 px-3 [[data-modified-setting]+&]:mt-1.5" : ""}`
  return (
    <div
      data-modified-setting={entry.set || undefined}
      className={`flex flex-col items-stretch justify-between gap-2.5 py-3 ${frame} ${compact ? "" : "@2xl/settings:flex-row @2xl/settings:items-center"}`}
    >
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex items-center gap-1.5">
          {entry.set && <Badge bare size="xs" tone="neutral" aria-hidden="true" />}
          <span className="type-body font-medium text-foreground">{entry.title}</span>
        </div>
        {entry.about && <span className="type-label text-muted-foreground">{entry.about}</span>}
        <span className="type-label text-muted-foreground/75">
          <Identifier>{entry.full_key}</Identifier>
        </span>
      </div>
      <div className="flex max-w-full shrink-0 flex-wrap items-center gap-2">
        {entry.type === "bool" && (
          <Switch checked={!!entry.value} onCheckedChange={(on) => onChange(entry, on)} aria-label={entry.title} />
        )}
        {isShortEnum && (
          <ToggleGroup
            size="sm"
            spacing={0}
            value={[String(entry.value)]}
            onValueChange={(v: string[]) => v[0] && onChange(entry, v[0])}
            aria-label={entry.title}
          >
            {entry.options?.map((o) => (
              <ToggleGroupItem key={o} value={o} className="capitalize">
                {o}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        )}
        {entry.type === "enum" && !isShortEnum && (
          <Select value={String(entry.value)} onValueChange={(v) => onChange(entry, v)}>
            <SelectTrigger size="sm" aria-label={entry.title} className="min-w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {entry.options?.map((o) => (
                <SelectItem key={o} value={o}>
                  {o}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        {entry.type === "int" && (
          <Input
            controlSize="xs"
            className="w-24 text-right tabular-nums"
            type="number"
            aria-label={entry.title}
            value={Number(entry.value)}
            onChange={(ev) => {
              const n = Number.parseInt(ev.target.value, 10)
              if (Number.isFinite(n)) onChange(entry, n)
            }}
          />
        )}
        {entry.type === "string" && (
          <Input
            controlSize="xs"
            className="w-60"
            aria-label={entry.title}
            defaultValue={String(entry.value ?? "")}
            key={String(entry.value)}
            onBlur={(ev) => {
              if (ev.target.value !== entry.value) onChange(entry, ev.target.value)
            }}
          />
        )}
        {entry.set && (
          <Button variant="outline" size="xs" title="Reset to default" onClick={() => onReset(entry)}>
            <Icon name="rotate-ccw" size={11} />
            Reset
          </Button>
        )}
      </div>
    </div>
  )
}

/** A choice in the editor's group pickers: the top level, else a group by its label. */
const TOP_CHOICE = "__top__"

function NavGroupConfigEditor() {
  // The same views, layers and developer-mode rule as the desk's menu (navGroups.ts), hidden items included.
  const views = app().views
  const { top, tree, unplaced, declared } = useAppMenu(views, true)
  const model = useNavModel(views)
  // An app that declares its menu may place items at the top level, in no group.
  const topLevel = declared
  const [saveError, setSaveError] = useState("")
  const [newTitle, setNewTitle] = useState("")
  const [newIcon, setNewIcon] = useState("folder")
  const [newParent, setNewParent] = useState<string>(TOP_CHOICE)

  const flatGroups = useMemo(() => {
    const out: { group: NavTreeNode; depth: number }[] = []
    const walk = (list: NavTreeNode[], depth: number) => {
      for (const g of list) {
        out.push({ group: g, depth })
        walk(g.subgroups, depth + 1)
      }
    }
    walk(tree, 1)
    return out
  }, [tree])
  // Titles, never ids; a title two groups share gets its parent's ("Tools › Advanced").
  const labels = useMemo(() => groupLabels(model.groups), [model.groups])
  const label = (id: string) => labels.get(id) ?? id
  const groupChoices = [
    ...(topLevel ? [{ value: TOP_CHOICE, label: "Top level" }] : []),
    ...flatGroups.map(({ group }) => ({ value: group.id, label: label(group.id) })),
  ]
  const parentChoices = (exclude?: string) => [
    { value: TOP_CHOICE, label: "Top level" },
    ...flatGroups
      .filter((g) => g.group.id !== exclude && g.depth < MAX_NAV_DEPTH)
      .map(({ group }) => ({ value: group.id, label: label(group.id) })),
  ]
  const groupOptions = (choices: { value: string; label: string }[]) =>
    choices.map((c) => {
      const node = flatGroups.find((g) => g.group.id === c.value)
      return (
        <SelectItem key={c.value} value={c.value}>
          <Icon name={node ? node.group.icon || "folder" : "list"} size={12} className="text-muted-foreground" />
          {node ? "— ".repeat(node.depth - 1) : ""}
          {c.label}
        </SelectItem>
      )
    })

  // The editor saves only the person's changes, measured against the menu without them.
  const save = (config: NavConfigOverride | null) => {
    setSaveError("")
    const done = config ? saveNavChanges(config) : saveNavOverride(null)
    done.catch((err: Error) => setSaveError(`The menu was not saved: ${err.message}`))
  }
  const changeItem = (id: string, change: Parameters<typeof withItemChange>[3]) =>
    save(withItemChange(readNavOverride(), resolveAppBaseMenu(views), id, change))
  const changeGroup = (id: string, change: Parameters<typeof withGroupChange>[3]) =>
    save(withGroupChange(readNavOverride(), resolveAppBaseMenu(views), id, change))

  const addGroup = (e: React.FormEvent) => {
    e.preventDefault()
    const title = newTitle.trim()
    if (!title) return
    const id = `custom.${title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")}-${Date.now().toString(36).slice(-3)}`
    changeGroup(id, {
      title,
      icon: newIcon.trim() || "folder",
      parentId: newParent === TOP_CHOICE ? TOP_LEVEL : newParent,
      order: model.groups.length * 10 + 100,
    })
    setNewTitle("")
  }

  const moveItemToGroup = (itemId: string, choice: string) =>
    changeItem(itemId, { groupId: choice === TOP_CHOICE ? TOP_LEVEL : choice })

  const nudgeItemOrder = (itemId: string, currentOrder: number, delta: number) =>
    changeItem(itemId, { order: currentOrder + delta })

  const toggleItemHidden = (itemId: string, hidden: boolean) => changeItem(itemId, { hidden })

  const nudgeGroupOrder = (group: NavTreeNode, delta: number) => changeGroup(group.id, { order: group.order + delta })

  const changeGroupParent = (group: NavTreeNode, parentId: string) =>
    changeGroup(group.id, { parentId: parentId === TOP_CHOICE ? TOP_LEVEL : parentId })

  const resetMenu = () => {
    save(null)
  }

  const itemRow = (item: NavItemDef) => {
    const hidden = item.hidden ?? false
    return (
      <div
        key={item.id}
        className="flex flex-wrap items-center gap-2 rounded-sm bg-muted/25 px-2 py-1 type-chrome hover:bg-muted/45"
      >
        <Icon name={item.icon || "app-window"} size={12} className="text-muted-foreground" />
        <span className={`min-w-0 ${hidden ? "text-muted-foreground line-through" : "font-medium text-foreground"}`}>
          {item.title}
        </span>
        <span className="ml-auto flex shrink-0 items-center gap-1">
          <Select
            value={item.groupId === TOP_LEVEL ? TOP_CHOICE : item.groupId}
            onValueChange={(g) => moveItemToGroup(item.id, String(g))}
            items={groupChoices}
          >
            <SelectTrigger size="sm" className="h-6 w-44 shrink-0" aria-label={`Group for ${item.title}`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent alignItemWithTrigger={false} align="start" className="w-auto">
              {groupOptions(groupChoices)}
            </SelectContent>
          </Select>
          <IconButton
            variant="chrome-icon"
            size="icon-xs"
            title="Move item up"
            onClick={() => nudgeItemOrder(item.id, item.order, -15)}
            label="Move item up"
            icon={<Icon name="arrow-up" size={11} />}
          />
          <IconButton
            variant="chrome-icon"
            size="icon-xs"
            title="Move item down"
            onClick={() => nudgeItemOrder(item.id, item.order, 15)}
            label="Move item down"
            icon={<Icon name="arrow-down" size={11} />}
          />
          <IconButton
            variant="chrome-icon"
            size="icon-xs"
            title={hidden ? "Show in menu" : "Hide from menu"}
            onClick={() => toggleItemHidden(item.id, !hidden)}
            label={hidden ? "Show in menu" : "Hide from menu"}
            icon={<Icon name={hidden ? "eye-off" : "eye"} size={11} />}
          />
        </span>
      </div>
    )
  }

  // A view the app's menu does not place: the person can place it.
  const unplacedRow = (item: NavItemDef) => (
    <div
      key={item.id}
      className="flex flex-wrap items-center gap-2 rounded-sm bg-muted/25 px-2 py-1 type-chrome hover:bg-muted/45"
    >
      <Icon name={item.icon || "app-window"} size={12} className="text-muted-foreground" />
      <span className="min-w-0 text-muted-foreground">{item.title}</span>
      <span className="ml-auto flex shrink-0 items-center gap-1">
        <Select value={null} onValueChange={(g) => g && moveItemToGroup(item.id, String(g))} items={groupChoices}>
          <SelectTrigger size="sm" className="h-6 w-44 shrink-0" aria-label={`Place ${item.title} in the menu`}>
            <SelectValue placeholder="Place in…" />
          </SelectTrigger>
          <SelectContent alignItemWithTrigger={false} align="start" className="w-auto">
            {groupOptions(groupChoices)}
          </SelectContent>
        </Select>
      </span>
    </div>
  )

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border/80 bg-card/60 p-3">
        <div className="flex flex-col gap-0.5">
          <div className="flex items-center gap-2">
            <span className="text-foreground type-chrome">Menu Hierarchy & Nav Groups</span>
            <Badge size="xs" variant="secondary">
              Up to {MAX_NAV_DEPTH} levels deep
            </Badge>
          </div>
          <span className="type-label text-muted-foreground">
            Modules and plugins can register nav groups or attach items via{" "}
            <span className="type-label">
              <Identifier>registerNavGroup</Identifier>
            </span>{" "}
            and{" "}
            <span className="type-label">
              <Identifier>registerNavItem</Identifier>
            </span>
            . Reorganize groups and order below.
          </span>
        </div>
        <Button variant="outline" size="xs" onClick={resetMenu}>
          <Icon name="rotate-ccw" size={11} />
          Reset Menu Defaults
        </Button>
      </div>

      {saveError && (
        <div className="rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-destructive type-chrome">
          {saveError}
        </div>
      )}

      <form
        onSubmit={addGroup}
        className="flex flex-wrap items-end gap-2 rounded-md border border-border/70 bg-muted/20 p-3"
      >
        <div className="flex min-w-44 flex-1 flex-col gap-1">
          <div>
            <SectionLabel>New Nav Group Title</SectionLabel>
          </div>
          <Input
            controlSize="xs"
            placeholder="e.g. Fleet Operations"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
          />
        </div>
        <div className="flex w-32 flex-col gap-1">
          <div>
            <SectionLabel>Icon</SectionLabel>
          </div>
          <Input controlSize="xs" placeholder="folder" value={newIcon} onChange={(e) => setNewIcon(e.target.value)} />
        </div>
        <div className="flex w-48 flex-col gap-1">
          <div>
            <SectionLabel>Parent Group (Max L{MAX_NAV_DEPTH})</SectionLabel>
          </div>
          <Select value={newParent} onValueChange={(v) => setNewParent(String(v))} items={parentChoices()}>
            <SelectTrigger size="sm" className="h-7 " aria-label="Parent group">
              <SelectValue />
            </SelectTrigger>
            <SelectContent alignItemWithTrigger={false} align="start" className="w-auto">
              {groupOptions(parentChoices())}
            </SelectContent>
          </Select>
        </div>
        <Button type="submit" size="sm" disabled={!newTitle.trim()}>
          <Icon name="plus" size={12} />
          Add Group
        </Button>
      </form>

      <div className="flex flex-col gap-2.5">
        {(topLevel || top.length > 0) && (
          <div className="flex flex-col gap-2 rounded-md border border-border/80 bg-card/70 p-2.5">
            <div className="flex flex-wrap items-center gap-2 border-b border-border/50 pb-2">
              <Icon name="list" size={13} className="text-primary" />
              <span className="text-foreground type-chrome">Top level</span>
            </div>
            {top.length === 0 ? (
              <p className="px-1 type-label text-muted-foreground italic">Nothing at the top level.</p>
            ) : (
              <div className="flex flex-col gap-1">{top.map(itemRow)}</div>
            )}
          </div>
        )}
        {flatGroups.map(({ group, depth }) => (
          <div
            key={group.id}
            className="flex flex-col gap-2 rounded-md border border-border/80 bg-card/70 p-2.5"
            style={{ marginLeft: `${(depth - 1) * 16}px` }}
          >
            <div className="flex flex-wrap items-center gap-2 border-b border-border/50 pb-2">
              <Icon name={group.icon || "folder"} size={13} className="text-primary" />
              <span className="text-foreground type-chrome">{label(group.id)}</span>
              <Badge size="xs" variant="outline">
                L{depth}
              </Badge>
              <span className="ml-auto flex items-center gap-1">
                <Select
                  value={group.parentId ?? TOP_CHOICE}
                  onValueChange={(v) => changeGroupParent(group, String(v))}
                  items={parentChoices(group.id)}
                >
                  <SelectTrigger size="sm" className="h-6 w-44 shrink-0" aria-label={`Parent of ${label(group.id)}`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent alignItemWithTrigger={false} align="start" className="w-auto">
                    {groupOptions(parentChoices(group.id))}
                  </SelectContent>
                </Select>
                <IconButton
                  variant="chrome-icon"
                  size="icon-xs"
                  title="Move group up"
                  onClick={() => nudgeGroupOrder(group, -15)}
                  label="Move group up"
                  icon={<Icon name="arrow-up" size={11} />}
                />
                <IconButton
                  variant="chrome-icon"
                  size="icon-xs"
                  title="Move group down"
                  onClick={() => nudgeGroupOrder(group, 15)}
                  label="Move group down"
                  icon={<Icon name="arrow-down" size={11} />}
                />
              </span>
            </div>

            {group.items.length === 0 ? (
              <p className="px-1 type-label text-muted-foreground italic">No direct items in this group.</p>
            ) : (
              <div className="flex flex-col gap-1">{group.items.map(itemRow)}</div>
            )}
          </div>
        ))}
        {unplaced.length > 0 && (
          <div className="flex flex-col gap-2 rounded-md border border-border/80 bg-card/70 p-2.5">
            <div className="flex flex-wrap items-center gap-2 border-b border-border/50 pb-2">
              <Icon name="circle-dashed" size={13} className="text-muted-foreground" />
              <span className="text-foreground type-chrome">Not in the menu</span>
              <span className="type-label text-muted-foreground">
                The app's menu does not place these. They open from the command palette.
              </span>
            </div>
            <div className="flex flex-col gap-1">{unplaced.map(unplacedRow)}</div>
          </div>
        )}
      </div>
    </div>
  )
}

function Settings({ win, desk }: ViewProps) {
  const [entries, setEntries] = useState<SettingEntry[]>(allSettings())
  const [error, setError] = useState("")
  const [lastApplied, setLastApplied] = useState("")
  const [undo, setUndo] = useState<{ before: SettingEntry; after: unknown; set: boolean } | null>(null)
  const [search, setSearch] = useState("")
  const requestedSection = typeof win?.args?.section === "string" ? (win.args.section as SettingsSectionId) : undefined
  const [section, setSection] = useState<SettingsSectionId>(requestedSection ?? "appearance")
  const sidebar = useSidebarState("settings", { open: true, sizePx: 236 })

  useEffect(() => {
    if (
      requestedSection &&
      (requestedSection === "changed" || SETTINGS_SECTIONS.some((s) => s.id === requestedSection))
    ) {
      setSection(requestedSection)
    }
  }, [requestedSection])

  const refresh = useCallback(() => void loadSettings().then(setEntries), [])
  useEffect(refresh, [refresh])
  useEvent("config.changed", refresh)

  const write = (key: string, value: unknown, override: boolean) =>
    override ? setSetting(key, value) : call("DELETE", `/api/settings/${encodeURIComponent(key)}`)
  const apply = async (entry: SettingEntry, value: unknown, override: boolean) => {
    setError("")
    try {
      await write(entry.full_key, value, override)
      setUndo({ before: entry, after: value, set: override })
      setLastApplied(override ? `${entry.title} updated` : `${entry.title} reset to default`)
      refresh()
    } catch (err) {
      setError(`${entry.title}: ${String(err)}`)
    }
  }
  const change = (entry: SettingEntry, value: unknown) => void apply(entry, value, true)
  const reset = (entry: SettingEntry) => void apply(entry, entry.default, false)
  const undoAvailable =
    undo &&
    entries.some((e) => e.full_key === undo.before.full_key && e.set === undo.set && Object.is(e.value, undo.after))
  const undoChange = async () => {
    if (!undoAvailable) return
    const { before } = undo
    try {
      await write(before.full_key, before.value, before.set)
      setUndo(null)
      setLastApplied(`${before.title} restored`)
      refresh()
    } catch (err) {
      setError(`${before.title}: ${String(err)}`)
    }
  }

  const visibleEntries = useMemo(
    () =>
      entries.filter(
        (e) =>
          e.full_key !== "surface.nav_config" &&
          e.full_key !== "agent.bindings" &&
          e.full_key !== "surface.objects_pinned" &&
          e.full_key !== "surface.objects_bookmarks",
      ),
    [entries],
  )

  const { account, app: accountApp } = useAccount()
  const [keysOpen, setKeysOpen] = useState(false)
  const q = search.trim().toLowerCase()
  const keyMatch = !!account && !!q && "api keys personal access tokens integrations".includes(q)
  const filteredEntries = useMemo(() => {
    if (!q) return []
    return visibleEntries.filter(
      (e) =>
        e.title.toLowerCase().includes(q) ||
        e.full_key.toLowerCase().includes(q) ||
        (e.about?.toLowerCase().includes(q) ?? false) ||
        e.scope.toLowerCase().includes(q),
    )
  }, [visibleEntries, q])

  const scopeTitle = (scope: string) =>
    scope === "surface"
      ? "Desk"
      : scope === "telemetry"
        ? "Telemetry"
        : (app().modules.find((m) => m.id === scope)?.title ?? scope)

  const appearanceEntries = visibleEntries.filter((e) => APPEARANCE_KEYS.has(e.full_key))
  const workspaceEntries = visibleEntries.filter((e) => WORKSPACE_KEYS.has(e.full_key))
  const agentEntries = visibleEntries.filter((e) => AGENT_KEYS.has(e.full_key))
  const moduleEntries = visibleEntries.filter(
    (e) => !APPEARANCE_KEYS.has(e.full_key) && !WORKSPACE_KEYS.has(e.full_key) && !AGENT_KEYS.has(e.full_key),
  )
  const connectionEntries = moduleEntries.filter((e) => settingSection(e) === "Integrations")
  const changedEntries = visibleEntries.filter((e) => e.set)

  const sectionEntries = (id: SettingsSectionId): SettingEntry[] => {
    if (id === "appearance") return appearanceEntries
    if (id === "workspace") return workspaceEntries
    if (id === "agent") return agentEntries
    if (id === "connections") return connectionEntries
    if (id === "modules") return moduleEntries
    if (id === "changed") return changedEntries
    return []
  }

  const directory = section === "modules" || section === "connections"
  const integrationsOnly = section === "connections"
  const ownerTitle = (scope: string) => (scope === "surface" ? "Global app" : scopeTitle(scope))
  const owners = Array.from(
    new Set(
      integrationsOnly
        ? ["surface", ...connectionEntries.map((e) => e.scope)]
        : [...app().modules.map((m) => m.id), ...moduleEntries.map((e) => e.scope)],
    ),
  ).sort((a, b) =>
    a === b ? 0 : a === "surface" ? -1 : b === "surface" ? 1 : ownerTitle(a).localeCompare(ownerTitle(b)),
  )
  const activeMeta =
    section === "changed"
      ? {
          id: "changed" as const,
          label: "Changed from default",
          icon: "history",
          subtitle: "Settings modified from their default values.",
        }
      : (SETTINGS_SECTIONS.find((s) => s.id === section) ?? SETTINGS_SECTIONS[0])
  const activeList = sectionEntries(section)
  const activeChangedCount = activeList.filter((e) => e.set).length

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <SidebarLayout
        side="left"
        width="md"
        open={sidebar.open}
        onOpenChange={sidebar.setOpen}
        sizePx={sidebar.sizePx}
        onSizeChange={sidebar.setSizePx}
        sidebarTitle="Settings"
        shortcut
        narrow="overlay"
        narrowBelow={760}
        className="min-h-0 flex-1"
        sidebar={
          <Sidebar label="Settings categories">
            <SidebarBody>
              <nav aria-label="Settings categories" className="flex flex-col gap-0.5">
                {SETTINGS_SECTIONS.map((s) => {
                  const list = sectionEntries(s.id)
                  const changed = list.filter((e) => e.set).length
                  const active = section === s.id
                  return (
                    <Item
                      key={s.id}
                      as="button"
                      size="default"
                      selected={active}
                      className="cursor-pointer"
                      onClick={() => setSection(s.id)}
                    >
                      <ItemMedia variant="icon">
                        <Icon name={s.icon} size={14} />
                      </ItemMedia>
                      <ItemContent>
                        <ItemTitle>{s.label}</ItemTitle>
                        <ItemDescription className="tabular-nums">
                          {s.id === "navigation"
                            ? "Menu groups"
                            : s.id === "places"
                              ? "Local & SSH folders"
                              : `${list.length} settings${changed > 0 ? ` · ${changed} changed` : ""}`}
                        </ItemDescription>
                      </ItemContent>
                    </Item>
                  )
                })}
                <div className="my-1.5 border-t border-sidebar-border" />
                <Item
                  as="button"
                  size="default"
                  selected={section === "changed"}
                  className="cursor-pointer"
                  onClick={() => setSection("changed")}
                >
                  <ItemMedia variant="icon">
                    <Icon name="rotate-ccw" size={14} />
                  </ItemMedia>
                  <ItemContent>
                    <ItemTitle>Changed from default</ItemTitle>
                    <ItemDescription className="tabular-nums">
                      {changedEntries.length} {changedEntries.length === 1 ? "setting" : "settings"} · Reset or review
                    </ItemDescription>
                  </ItemContent>
                </Item>
              </nav>
            </SidebarBody>
          </Sidebar>
        }
      >
        <div className="@container/settings flex h-full min-h-0 flex-col bg-background">
          <ViewHeader
            compact
            leading={<SidebarToggle />}
            title="Settings"
            summary={
              <span className="inline-flex items-center gap-1.5 tabular-nums">
                <span>{visibleEntries.length} settings</span>
                {changedEntries.length > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <Button variant="link" size="xs" onClick={() => setSection("changed")}>
                      {changedEntries.length} changed from default
                    </Button>
                  </>
                )}
              </span>
            }
          >
            <div className="relative flex w-full min-w-0 items-center @2xl/settings:w-56">
              <Input
                controlSize="xs"
                placeholder="Search settings…"
                aria-label="Search settings"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              {search && (
                <IconButton
                  variant="chrome-icon"
                  size="icon-xs"
                  className="absolute right-0.5"
                  onClick={() => setSearch("")}
                  label="Clear search"
                  icon={<Icon name="x" size={11} />}
                />
              )}
            </div>
          </ViewHeader>

          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto @2xl/settings:flex-row @2xl/settings:overflow-hidden">
            {/* Active category pane (stays open beside Matches when searching, 09-settings d2) */}
            <div className="min-w-0 shrink-0 px-3 py-4 @2xl/settings:min-h-0 @2xl/settings:flex-1 @2xl/settings:overflow-y-auto @2xl/settings:px-6">
              <div className={directory ? "flex flex-col gap-4" : "flex max-w-2xl flex-col gap-4"}>
                <BuildEvidence />
                {error && (
                  <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 type-chrome text-destructive">
                    {error}
                  </div>
                )}

                <header className="flex flex-wrap items-baseline justify-between gap-2 pb-1">
                  <div className="flex items-baseline gap-2.5">
                    <h2 className="type-title text-foreground">{activeMeta.label}</h2>
                    {section !== "navigation" && section !== "places" && (
                      <span className="type-label text-muted-foreground tabular-nums">
                        {activeList.length} settings{activeChangedCount > 0 ? ` · ${activeChangedCount} changed` : ""}
                      </span>
                    )}
                  </div>
                  {section === "workspace" && (
                    <Button variant="outline" size="xs" onClick={() => void desk.open("surface.layouts")}>
                      <Icon name="layout-dashboard" size={12} />
                      Manage Saved Layouts
                    </Button>
                  )}
                </header>

                {section === "appearance" && (
                  <div className="flex flex-col">
                    {appearanceEntries.map((e) => (
                      <SettingControl key={e.full_key} entry={e} onChange={change} onReset={reset} />
                    ))}
                  </div>
                )}

                {section === "workspace" && (
                  <div className="flex flex-col">
                    {workspaceEntries.map((e) => (
                      <SettingControl key={e.full_key} entry={e} onChange={change} onReset={reset} />
                    ))}
                  </div>
                )}

                {section === "places" && <PlacesSettings />}

                {section === "navigation" && <NavGroupConfigEditor />}

                {section === "agent" && (
                  <div className="flex flex-col gap-5">
                    <section className="flex flex-col gap-2">
                      <SectionLabel>Module Agents</SectionLabel>
                      <AgentBindings />
                    </section>
                    <section className="flex flex-col">
                      <SectionLabel>Agent & Context Settings</SectionLabel>
                      {agentEntries.map((e) => (
                        <SettingControl key={e.full_key} entry={e} onChange={change} onReset={reset} />
                      ))}
                    </section>
                  </div>
                )}

                {integrationsOnly && account && (
                  <Card size="sm">
                    <CardContent className="flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <CardTitle>API keys</CardTitle>
                        <CardDescription>
                          Give an integration access through your account. Choose what each key can do and when it
                          expires.
                        </CardDescription>
                      </div>
                      <Button size="sm" variant="outline" onClick={() => setKeysOpen(true)}>
                        <Icon name="key-square" size={14} /> Manage API keys
                      </Button>
                    </CardContent>
                  </Card>
                )}
                {account && <KeysDialog me={account} app={accountApp} open={keysOpen} onOpenChange={setKeysOpen} />}
                {integrationsOnly && <ServiceConnections />}
                {directory && (
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,15rem),1fr))] gap-3">
                    {owners.map((scope) => {
                      const list = activeList.filter((e) => e.scope === scope)
                      const sections = Array.from(new Set(list.map(settingSection))).sort((a, b) =>
                        a === b ? 0 : a === "General" ? -1 : b === "General" ? 1 : a.localeCompare(b),
                      )
                      const title = ownerTitle(scope)
                      return (
                        <Dialog key={`${section}:${scope}`} scope="window">
                          <DialogTrigger
                            nativeButton={false}
                            render={<Card size="sm" interactive />}
                            aria-label={title}
                          >
                            <CardContent>
                              <CardTitle>{title}</CardTitle>
                              <CardDescription>
                                {list.length} {list.length === 1 ? "setting" : "settings"}
                              </CardDescription>
                            </CardContent>
                          </DialogTrigger>
                          <DialogContent scope="window" width="lg">
                            <DialogHeader>
                              <DialogTitle>{title}</DialogTitle>
                            </DialogHeader>
                            <DialogBody>
                              {sections.length ? (
                                <Tabs defaultValue={sections[0]}>
                                  <TabsList aria-label="Configuration sections">
                                    {sections.map((name) => (
                                      <TabsTrigger key={name} value={name}>
                                        {name}
                                      </TabsTrigger>
                                    ))}
                                  </TabsList>
                                  {sections.map((name) => (
                                    <TabsContent
                                      key={name}
                                      value={name}
                                      className="@container/settings [&>[data-modified-setting]+[data-modified-setting]]:mt-3"
                                    >
                                      {list
                                        .filter((e) => settingSection(e) === name)
                                        .map((e) => (
                                          <SettingControl
                                            inDialog
                                            key={e.full_key}
                                            entry={e}
                                            onChange={change}
                                            onReset={reset}
                                          />
                                        ))}
                                    </TabsContent>
                                  ))}
                                </Tabs>
                              ) : (
                                <p className="type-body text-muted-foreground">
                                  {integrationsOnly
                                    ? "No global integrations configured."
                                    : "This module has no registered settings."}
                                </p>
                              )}
                            </DialogBody>
                            {error && (
                              <p role="alert" className="type-label text-destructive">
                                {error}
                              </p>
                            )}
                            {undoAvailable && list.some((e) => e.full_key === undo?.before.full_key) && (
                              <FootLine>
                                <FootLineCounts>{lastApplied}</FootLineCounts>
                                <Button variant="link" size="xs" onClick={() => void undoChange()}>
                                  Undo
                                </Button>
                              </FootLine>
                            )}
                          </DialogContent>
                        </Dialog>
                      )
                    })}
                  </div>
                )}

                {section === "changed" &&
                  (changedEntries.length === 0 ? (
                    <p className="py-6 type-body text-muted-foreground">All settings are at their defaults.</p>
                  ) : (
                    <div className="flex flex-col">
                      {changedEntries.map((e) => (
                        <SettingControl key={e.full_key} entry={e} onChange={change} onReset={reset} />
                      ))}
                    </div>
                  ))}
              </div>
            </div>

            {/* Side-by-side Matches column when searching (09-settings d2 winner!) */}
            {q && (
              <aside
                aria-label="Search matches"
                className="order-first flex min-w-0 shrink-0 flex-col border-b border-border bg-background @2xl/settings:order-last @2xl/settings:w-80 @2xl/settings:border-b-0 @2xl/settings:border-l"
              >
                <div className="flex shrink-0 items-center justify-between gap-2 px-4 pt-3 pb-2">
                  <span className="type-label text-muted-foreground tabular-nums">
                    <span className="type-eyebrow">Matches</span> · {filteredEntries.length + Number(keyMatch)}
                  </span>
                  <Button variant="ghost" size="xs" onClick={() => setSearch("")}>
                    Clear
                  </Button>
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
                  <p className="pb-2 type-label text-muted-foreground">
                    Every category, by name, key and description. Change a value here; it applies at once.
                  </p>
                  {keyMatch && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setSection("connections")
                        setSearch("")
                        setKeysOpen(true)
                      }}
                    >
                      <Icon name="key-square" size={14} /> API keys · Integrations
                    </Button>
                  )}
                  {!keyMatch && filteredEntries.length === 0 ? (
                    <p className="py-6 type-label text-muted-foreground">No matching settings.</p>
                  ) : (
                    <div className="flex flex-col">
                      {filteredEntries.map((e) => (
                        <SettingControl key={e.full_key} entry={e} onChange={change} onReset={reset} compact />
                      ))}
                    </div>
                  )}
                </div>
              </aside>
            )}
          </div>

          <FootLine variant="pane">
            <FootLineCounts>
              <span>Changes apply at once</span>
            </FootLineCounts>
            {lastApplied && (
              <span role="status" className="truncate type-label text-muted-foreground">
                {lastApplied}
              </span>
            )}
            {undoAvailable && (
              <Button variant="link" size="xs" onClick={() => void undoChange()}>
                Undo
              </Button>
            )}
          </FootLine>
        </div>
      </SidebarLayout>
    </div>
  )
}

function Layouts({ desk }: ViewProps) {
  const [layouts, setLayouts] = useState<LayoutDef[]>([])
  const [name, setName] = useState("")
  const [error, setError] = useState("")
  const refresh = useCallback(() => void listLayouts().then(setLayouts), [])
  useEffect(refresh, [refresh])
  useEvent("desk.layouts", refresh)
  const active = deskState().active

  const save = (n: string) => {
    setError("")
    saveLayout(n)
      .then(() => setName(""))
      .catch((err: Error) => setError(err.message))
  }
  return (
    <div className="flex h-full min-h-0 flex-col">
      <ViewHeader compact title="Layouts" summary={layouts.length + " saved"} />
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
        <p className="text-muted-foreground">
          A layout is an arrangement you can come back to: which windows are open, how they sit, and the setup that goes
          with them (your mode, the agent's standing instructions, the reflexes that are on).
        </p>
        <form
          className="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (name.trim()) save(name.trim())
          }}
        >
          <Input
            controlSize="xs"
            className="flex-1"
            placeholder="Save the desk as it is now, as…"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Button type="submit" disabled={!name.trim()}>
            Save
          </Button>
        </form>
        {error && <p className="text-destructive">{error}</p>}
        {layouts.length === 0 && <p className="text-muted-foreground type-chrome">No saved layouts yet.</p>}
        {layouts.map((l) => (
          <div
            key={l.name}
            className="flex flex-col gap-2 rounded-lg border bg-card p-3 data-[on=true]:border-ring"
            data-on={l.name === active}
          >
            <div className="flex flex-wrap items-center gap-2">
              <Icon name="layout-dashboard" size={15} />
              <strong>{l.name}</strong>
              {l.name === active && (
                <Badge size="xs" variant="secondary">
                  in use
                </Badge>
              )}
              <span className="flex-1" />
              <Button variant="outline" size="sm" onClick={() => void loadLayout(l.name)}>
                Arrange
              </Button>
              <Button
                variant="outline"
                size="sm"
                title="Replace it with the desk as it is now"
                onClick={() => save(l.name)}
              >
                Update
              </Button>
              <Button
                variant="destructive"
                size="sm"
                onClick={() => {
                  void desk
                    .confirm({
                      title: `Delete layout “${l.name}”?`,
                      message: "This saved arrangement will be removed.",
                      confirmLabel: "Delete",
                      danger: true,
                    })
                    .then((yes) => {
                      if (yes) void deleteLayout(l.name).then(refresh)
                    })
                }}
              >
                Delete
              </Button>
            </div>
            {l.about && <p className="text-muted-foreground">{l.about}</p>}
            <p className="text-muted-foreground type-chrome">
              {l.mode} · {l.windows.map((w) => w.title || w.view).join(", ") || "no windows"}
            </p>
            {l.setup && Object.keys(l.setup).length > 0 && (
              <dl className="grid gap-1 type-chrome [&_dd]:text-muted-foreground [&_div]:flex [&_div]:gap-2 [&_dt]:w-24 [&_dt]:shrink-0 [&_dt]:text-muted-foreground">
                {Object.entries(l.setup).map(([k, v]) => (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd>{typeof v === "string" ? v : JSON.stringify(v)}</dd>
                  </div>
                ))}
              </dl>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}

function Marks(_: ViewProps) {
  const [marks, setMarks] = useState<Mark[]>([])
  const [showDone, setShowDone] = useState(false)
  const [tab, setTab] = useState<"marks" | "saved">("marks")
  const { pinned, bookmarks } = useSavedObjects()
  const refresh = useCallback(() => void call<Mark[]>("GET", "/api/marks?all=1").then(setMarks), [])
  useEffect(refresh, [refresh])
  useEvent("marks.changed", refresh)

  const openMarks = useMemo(() => marks.filter((m) => m.status !== "resolved"), [marks])
  const doneMarks = useMemo(() => marks.filter((m) => m.status === "resolved"), [marks])
  const visibleMarks = showDone ? marks : openMarks
  const savedTotal = pinned.length + bookmarks.length

  return (
    <div className="flex h-full min-h-0 flex-col">
      <ViewHeader
        compact
        title="Marks"
        controlsAlign="start"
        viewSwitch={
          <ToggleGroup
            size="sm"
            spacing={0}
            aria-label="Marks view"
            value={[tab]}
            onValueChange={([value]) => {
              if (value === "marks" || value === "saved") setTab(value)
            }}
          >
            <ToggleGroupItem value="marks">Marks ({openMarks.length})</ToggleGroupItem>
            <ToggleGroupItem value="saved">Pinned &amp; Bookmarks ({savedTotal})</ToggleGroupItem>
          </ToggleGroup>
        }
      >
        {tab === "marks" && doneMarks.length > 0 && (
          <Button
            aria-pressed={showDone}
            variant={showDone ? "secondary" : "ghost"}
            size="xs"
            onClick={() => setShowDone(!showDone)}
          >
            <Icon name={showDone ? "eye-off" : "eye"} size={12} /> Show done ({doneMarks.length})
          </Button>
        )}
      </ViewHeader>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4 type-body">
        {tab === "marks" ? (
          <>
            <p className="text-muted-foreground">
              Marks are notes pinned to a part of something, by you or the agent. Click a reference chip to inspect or
              open the object.
            </p>
            {visibleMarks.length === 0 && <p className="text-muted-foreground type-chrome">No open marks.</p>}
            {visibleMarks.map((m) => (
              <MarkCard key={m.id} mark={m} />
            ))}
          </>
        ) : (
          <div className="flex flex-col gap-4">
            <p className="text-muted-foreground">
              Objects you have pinned or bookmarked from any module or reference card across the desk.
            </p>
            <SavedObjectsSection
              title="Pinned Objects"
              icon="pin"
              emptyText="No pinned objects yet. Use Pin in any object action menu (⋯) to keep items here."
              items={pinned}
              onRemove={(item) => toggleObjectPin({ kind: item.kind, id: item.id, title: item.title })}
            />
            <SavedObjectsSection
              title="Bookmarks"
              icon="bookmark"
              emptyText="No bookmarked objects yet. Use Bookmark in any object action menu (⋯) to save items for later."
              items={bookmarks}
              onRemove={(item) => toggleObjectBookmark({ kind: item.kind, id: item.id, title: item.title })}
            />
          </div>
        )}
      </div>
    </div>
  )
}

function SavedObjectsSection({
  title,
  icon,
  emptyText,
  items,
  onRemove,
}: {
  title: string
  icon: string
  emptyText: string
  items: SavedObjectItem[]
  onRemove: (item: SavedObjectItem) => void
}) {
  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center gap-1.5 text-foreground type-chrome">
        <Icon name={icon} size={13} className="text-primary" />
        <span>{title}</span>
        <Badge size="xs" variant="outline">
          {items.length}
        </Badge>
      </div>
      {items.length === 0 ? (
        <p className="rounded-md border border-border/60 bg-card/40 px-3 py-2.5 text-muted-foreground type-chrome">
          {emptyText}
        </p>
      ) : (
        <div className="flex flex-col gap-1.5">
          {items.map((item) => (
            <div
              key={`${item.kind}:${item.id}`}
              className="flex items-center gap-2 rounded-md border border-border/80 bg-card px-2.5 py-2"
            >
              <Button
                type="button"
                variant="ghost"
                className="flex h-auto min-w-0 flex-1 flex-col items-start gap-0.5   text-left"
                onClick={() => openCiteDrawer({ kind: item.kind, canonical: item.id })}
              >
                <span className="truncate text-foreground type-chrome">{item.title || item.id}</span>
                <span className="truncate type-label text-muted-foreground">
                  {item.kind}:{item.id}
                  {item.subtitle ? ` · ${item.subtitle}` : ""}
                </span>
              </Button>
              <ObjectActionsMenu
                obj={{
                  kind: item.kind,
                  id: item.id,
                  title: item.title,
                  subtitle: item.subtitle,
                }}
              />
              <IconButton
                type="button"
                variant="chrome-icon"
                size="icon-xs"
                title={`Remove from ${title.toLowerCase()}`}
                onClick={() => onRemove(item)}
                label={`Remove from ${title.toLowerCase()}`}
                icon={<Icon name="x" size={12} />}
              />
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

function MarkCard({ mark }: { mark: Mark }) {
  const [reply, setReply] = useState("")
  const isResolved = mark.status === "resolved"
  return (
    <div
      className="flex flex-col gap-2 rounded-lg border bg-card p-3 data-[author=agent]:border-l-2 data-[author=agent]:border-l-primary data-[resolved=true]:opacity-65"
      data-author={mark.author}
      data-resolved={isResolved}
    >
      <div className="flex items-center gap-2">
        <Icon name={mark.author === "agent" ? "bot" : "user"} size={14} />
        <div className="min-w-0 truncate text-muted-foreground type-chrome" title={mark.ref}>
          <CiteText text={mark.ref} />
        </div>
        {isResolved && (
          <Badge size="xs" variant="outline">
            done
          </Badge>
        )}
        <span className="flex-1" />
        {!isResolved && (
          <Button variant="link" size="xs" onClick={() => void resolveMark(mark.id)}>
            resolve
          </Button>
        )}
      </div>
      {mark.quote && <blockquote className="border-l-2 pl-2.5 text-muted-foreground italic">{mark.quote}</blockquote>}
      <p>{mark.body}</p>
      {mark.replies?.map((r) => (
        <p key={r.created + r.body} className="flex items-center gap-1.5 pl-2 text-muted-foreground">
          <Icon name={r.author === "agent" ? "bot" : "user"} size={12} /> {r.body}
        </p>
      ))}
      {!isResolved && (
        <form
          className="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (reply.trim()) void replyMark(mark.id, reply.trim()).then(() => setReply(""))
          }}
        >
          <Input
            controlSize="xs"
            className="flex-1"
            placeholder="Reply…"
            value={reply}
            onChange={(e) => setReply(e.target.value)}
          />
        </form>
      )}
    </div>
  )
}

export const coreWeb: ModuleWeb = {
  views: {
    "surface/start": StartBoard,
    "surface/settings": Settings,
    "surface/layouts": Layouts,
    "surface/marks": Marks,
    "surface/requests": RequestsWindow,
    "surface/cards": RequestsWindow,
    "surface/cards-legacy": CardsWindow,
    "surface/activity": ActivityTimelineWindow,
    "surface/context": ContextInspector,
    "surface/cite": CiteRecordView,
  },
}
