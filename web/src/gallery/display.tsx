/** Showing things: rows, tables, cards, regions, status, diffs. */

import { AlertTriangle, ChevronRight, FileText, Folder, Inbox, MoreHorizontal, ShieldAlert } from "lucide-react"
import { useState } from "react"
import { Avatar, AvatarFallback, AvatarGroup, AvatarGroupCount } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardHoverActions,
  CardLead,
  CardProgressRing,
  CardTitle,
  CardWell,
} from "@/components/ui/card"
import { CodeOutput } from "@/components/ui/code-output"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { ArrivalMarker, FootLine, FootLineActions, FootLineCounts } from "@/components/ui/foot-line"
import { IconButton } from "@/components/ui/icon-button"
import { Identifier } from "@/components/ui/identifier"
import { InlineEdit } from "@/components/ui/inline-edit"
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
  ItemTrailing,
} from "@/components/ui/item"
import { LaneTab, LaneTabs } from "@/components/ui/lane-tabs"
import { MetaLine } from "@/components/ui/meta-line"
import { Progress } from "@/components/ui/progress"
import {
  RecordHeader,
  RecordHeaderActions,
  RecordHeaderEyebrow,
  RecordHeaderFacts,
  RecordHeaderTitle,
} from "@/components/ui/record-header"
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable"
import { ScrollArea } from "@/components/ui/scroll-area"
import { SectionLabel } from "@/components/ui/section-label"
import { SegmentedMeter } from "@/components/ui/segmented-meter"
import { Separator } from "@/components/ui/separator"
import {
  Sidebar,
  SidebarBody,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarLayout,
  SidebarToggle,
  useSidebarStack,
} from "@/components/ui/sidebar"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Timeline, TimelineFold, TimelineGroup, TimelineItem } from "@/components/ui/timeline"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { ViewHeader } from "@/components/ui/view-header"
import {
  Widget,
  WidgetBoard,
  WidgetBody,
  WidgetFigure,
  WidgetFooter,
  WidgetHeader,
  WidgetMore,
} from "@/components/ui/widget"
import { OverlayRegion, WindowScope } from "@/components/ui/window-scope"
import { Compositions } from "./compositions"
import { Diff } from "./diff"
import { Section, Specimen } from "./Specimen"

const SIDEBAR_QUEUE_INITIAL = [
  {
    id: "req-1",
    group: "Needs you",
    title: "Approve production secret rotation",
    meta: "Requests · High risk",
    age: "12m",
    tone: "attention" as const,
    body: "Rotate the signing key for the workspace token broker and confirm active sessions stay valid.",
  },
  {
    id: "req-2",
    group: "Needs you",
    title: "Confirm Surface v0.30 token release",
    meta: "Surface · CW-20261202-0015",
    age: "28m",
    tone: "warning" as const,
    body: "Review Surface Dark and Light contrast checks at 1280 and 390 before publishing the next tag.",
  },
  {
    id: "req-3",
    group: "Recent",
    title: "Verify registry lock sync",
    meta: "Registry · 85 files",
    age: "1h",
    tone: "success" as const,
    body: "All installed registry components match their source manifest with zero new style debt.",
  },
]

function SidebarAndFootLineDemo() {
  const [frame, setFrame] = useState<HTMLDivElement | null>(null)
  const [items, setItems] = useState(SIDEBAR_QUEUE_INITIAL)
  const [selectedId, setSelectedId] = useState(SIDEBAR_QUEUE_INITIAL[0].id)
  const [heldCount, setHeldCount] = useState(1)
  const stack = useSidebarStack()
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [narrowMode, setNarrowMode] = useState<"overlay" | "stack">("overlay")

  const selected = items.find((it) => it.id === selectedId) ?? items[0]
  const needsYou = items.filter((it) => it.group === "Needs you")
  const recent = items.filter((it) => it.group === "Recent")

  const revealHeld = () => {
    if (heldCount <= 0) return
    const nextNum = items.length + 1
    setItems((prev) => [
      {
        id: `req-${nextNum}`,
        group: "Needs you",
        title: `New approval #${nextNum} held for review`,
        meta: "Requests · Arrived while working",
        age: "now",
        tone: "attention" as const,
        body: "This item was held behind the arrival marker so your current scroll position and selection stayed steady.",
      },
      ...prev,
    ])
    setHeldCount(0)
  }

  return (
    <div
      ref={setFrame}
      className="relative flex h-[24rem] w-full flex-col overflow-hidden rounded-lg border border-border bg-background"
    >
      <WindowScope container={frame}>
        <OverlayRegion className="flex min-h-0 flex-1 flex-col">
          <SidebarLayout
            side="left"
            width="md"
            open={sidebarOpen}
            onOpenChange={setSidebarOpen}
            narrow={narrowMode}
            stack={narrowMode === "stack" ? stack : undefined}
            narrowBelow={640}
            sidebarTitle="Queue"
            backLabel="Queue"
            shortcut
            sidebar={
              <Sidebar label="Queue sidebar">
                <SidebarHeader>
                  <span className="truncate type-chrome text-foreground">Queue</span>
                  <span className="ml-auto type-label text-muted-foreground tabular-nums">{items.length}</span>
                </SidebarHeader>
                <SidebarBody>
                  <SidebarGroup>
                    <SidebarGroupLabel>
                      <span>Needs you</span>
                      <span className="tabular-nums">{needsYou.length}</span>
                    </SidebarGroupLabel>
                    <ItemGroup density="dense">
                      {needsYou.map((it) => (
                        <Item
                          key={it.id}
                          as="button"
                          size="dense"
                          selected={it.id === selected.id}
                          onClick={() => {
                            setSelectedId(it.id)
                            if (narrowMode === "stack") stack.setPage("detail")
                          }}
                        >
                          <ItemMedia variant="icon">
                            <Badge bare tone={it.tone} aria-hidden="true" />
                          </ItemMedia>
                          <ItemContent>
                            <ItemTitle>{it.title}</ItemTitle>
                            <ItemDescription>{it.meta}</ItemDescription>
                          </ItemContent>
                          <ItemTrailing>{it.age}</ItemTrailing>
                        </Item>
                      ))}
                    </ItemGroup>
                  </SidebarGroup>
                  <SidebarGroup>
                    <SidebarGroupLabel>
                      <span>Recent</span>
                      <span className="tabular-nums">{recent.length}</span>
                    </SidebarGroupLabel>
                    <ItemGroup density="dense">
                      {recent.map((it) => (
                        <Item
                          key={it.id}
                          as="button"
                          size="dense"
                          selected={it.id === selected.id}
                          onClick={() => {
                            setSelectedId(it.id)
                            if (narrowMode === "stack") stack.setPage("detail")
                          }}
                        >
                          <ItemMedia variant="icon">
                            <Badge bare tone={it.tone} aria-hidden="true" />
                          </ItemMedia>
                          <ItemContent>
                            <ItemTitle>{it.title}</ItemTitle>
                            <ItemDescription>{it.meta}</ItemDescription>
                          </ItemContent>
                          <ItemTrailing>{it.age}</ItemTrailing>
                        </Item>
                      ))}
                    </ItemGroup>
                  </SidebarGroup>
                </SidebarBody>
                <SidebarFooter>
                  <ArrivalMarker count={heldCount} message="waiting in queue" onReveal={revealHeld} />
                  <FootLine variant="pane">
                    <FootLineCounts>
                      <span>{needsYou.length} waiting</span>
                      <span>·</span>
                      <span>{items.length} total</span>
                    </FootLineCounts>
                    <FootLineActions>
                      <Button variant="ghost" size="xs" onClick={() => setHeldCount((c) => c + 1)}>
                        + Hold 1
                      </Button>
                    </FootLineActions>
                  </FootLine>
                </SidebarFooter>
              </Sidebar>
            }
          >
            <ViewHeader
              compact
              controlsAlign="start"
              leading={<SidebarToggle />}
              title={selected.title}
              summary={selected.meta}
              viewSwitch={
                <ToggleGroup
                  size="sm"
                  value={[narrowMode]}
                  onValueChange={(values) => {
                    const next = values[0]
                    if (next === "overlay" || next === "stack") setNarrowMode(next)
                  }}
                  aria-label="Narrow sidebar mode"
                >
                  <ToggleGroupItem value="overlay">Overlay</ToggleGroupItem>
                  <ToggleGroupItem value="stack">Stack</ToggleGroupItem>
                </ToggleGroup>
              }
            />
            <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3.5">
              <MetaLine items={[selected.group, selected.meta, `Updated ${selected.age}`]} />
              <CardWell tone={selected.tone === "success" ? undefined : selected.tone} label="Next decision">
                {selected.body}
              </CardWell>
              <p className="type-body text-muted-foreground">
                Drag the sidebar hairline, press ⌘B inside this window, or resize below 640px to switch between overlay
                and stacked list/detail navigation.
              </p>
            </div>
            <FootLine variant="action-bar">
              <FootLineCounts>
                <span>{selected.group}</span>
                <span>·</span>
                <span>{items.length} items</span>
              </FootLineCounts>
              <FootLineActions>
                <Button variant="outline" size="sm">
                  Defer
                </Button>
                <Button size="sm">Approve</Button>
              </FootLineActions>
            </FootLine>
          </SidebarLayout>
        </OverlayRegion>
      </WindowScope>
    </div>
  )
}

function RecordAndTimelineDemo() {
  const [name, setName] = useState("Token broker service")
  const [summary, setSummary] = useState("Issues short-lived scoped credentials for local workspace modules.")
  const originalName = "Token broker"

  return (
    <div className="flex w-full flex-col overflow-hidden rounded-lg border border-border bg-background">
      <RecordHeader>
        <RecordHeaderEyebrow>
          <span>Service</span>
          <Identifier>svc.token-broker</Identifier>
          <Badge size="xs" tone="success">
            Healthy
          </Badge>
          <RecordHeaderActions>
            <Button size="xs" variant="outline" onClick={() => setName(originalName)}>
              Reset title
            </Button>
            <Button size="xs">Apply changes</Button>
          </RecordHeaderActions>
        </RecordHeaderEyebrow>
        <RecordHeaderTitle>
          <InlineEdit variant="heading" label="Record name" value={name} heldPrevious={originalName} onSave={setName} />
        </RecordHeaderTitle>
        <RecordHeaderFacts>
          <MetaLine items={["Owned by Platform", "Region us-central", "Updated 4m ago"]} />
        </RecordHeaderFacts>
      </RecordHeader>

      <div className="flex flex-col gap-4 p-4">
        <div className="flex flex-col gap-1">
          <SectionLabel>Description</SectionLabel>
          <InlineEdit variant="body" label="Record description" multiline value={summary} onSave={setSummary} />
        </div>

        <Timeline>
          <TimelineGroup label="Today">
            <TimelineItem
              tone="attention"
              time="14:22"
              duration="1.8s"
              detail={
                <div className="flex flex-col gap-2">
                  <code className="type-identifier type-label text-foreground">
                    rotate_signing_key --scope=workspace --grace=15m
                  </code>
                  <div className="flex items-center gap-2">
                    <Button size="xs" variant="outline">
                      Open full log
                    </Button>
                  </div>
                </div>
              }
              defaultOpen
            >
              <span className="font-medium">Aeryn</span>
              <span className="text-muted-foreground">requested approval for</span>
              <Identifier>req.418</Identifier>
            </TimelineItem>
            <TimelineItem
              tone="destructive"
              time="14:19"
              duration="420ms"
              detailLabel="Error"
              detail={
                <div className="flex flex-col gap-2">
                  <span className="type-label text-foreground">
                    Keystore health check returned HTTP 503 during dry run.
                  </span>
                  <div className="flex items-center gap-2">
                    <Button size="xs" variant="outline">
                      Re-run check
                    </Button>
                  </div>
                </div>
              }
            >
              <span className="font-medium">Health probe</span>
              <span className="text-muted-foreground">failed on</span>
              <Identifier>keystore.local</Identifier>
            </TimelineItem>
            <TimelineFold count={2} label="2 routine checks">
              <TimelineItem tone="success" time="14:12" duration="95ms">
                <span className="font-medium">Verifier</span>
                <span className="text-muted-foreground">validated schema</span>
                <Identifier>v0.30.0</Identifier>
              </TimelineItem>
              <TimelineItem tone="success" time="14:10" duration="110ms">
                <span className="font-medium">Verifier</span>
                <span className="text-muted-foreground">checked token TTL bounds</span>
              </TimelineItem>
            </TimelineFold>
          </TimelineGroup>
          <TimelineGroup label="Yesterday">
            <TimelineItem tone="success" time="18:04">
              <span className="font-medium">Chrispian</span>
              <span className="text-muted-foreground">promoted</span>
              <Identifier>svc.token-broker</Identifier>
              <span className="text-muted-foreground">to local UAT</span>
            </TimelineItem>
          </TimelineGroup>
        </Timeline>
      </div>
    </div>
  )
}

const ROWS = [
  { name: "notes", kind: "module", state: "running" },
  { name: "drafts", kind: "module", state: "running" },
  { name: "builder", kind: "module", state: "stopped" },
]

const CODE_SAMPLE = `$ surface ui sync\nsynced 91 items, 100 files (registry and page copies match)\n\n  card-approval   ok   a long line that scrolls sideways when the output is wider than its container, as a tool result can be\n  card-choice     ok\n  badge           ok\n  button          ok\n  context-menu    ok\n  field           ok\n  table           ok`

export function Display() {
  return (
    <>
      <Compositions />
      <Section title="Rows" about="Item in each variant and size; a Table.">
        {(["default", "outline", "muted"] as const).map((v) => (
          <Specimen key={v} id={`display/item-${v}`} label={`Item variant="${v}"`}>
            <Item variant={v}>
              <ItemMedia variant="icon">
                <FileText />
              </ItemMedia>
              <ItemContent>
                <ItemTitle>Launch notes</ItemTitle>
                <ItemDescription>markdown · r2 · 7 lines</ItemDescription>
              </ItemContent>
              <ItemActions>
                <Button variant="ghost" size="icon-sm" aria-label="Open">
                  <ChevronRight />
                </Button>
              </ItemActions>
            </Item>
          </Specimen>
        ))}
        <Specimen id="display/item-sizes" label='Item size="sm" and "xs"'>
          <div className="flex w-full flex-col gap-1">
            <Item size="sm" variant="outline">
              <ItemContent>
                <ItemTitle>Small</ItemTitle>
              </ItemContent>
            </Item>
            <Item size="xs" variant="outline">
              <ItemContent>
                <ItemTitle>Extra small</ItemTitle>
              </ItemContent>
            </Item>
          </div>
        </Specimen>
        <Specimen id="display/table" label="Table" wide>
          <Table>
            <TableCaption>The modules of this app.</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Kind</TableHead>
                <TableHead className="text-right">State</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {ROWS.map((r) => (
                <TableRow key={r.name}>
                  <TableCell className="font-medium">{r.name}</TableCell>
                  <TableCell>{r.kind}</TableCell>
                  <TableCell className="text-right">{r.state}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Specimen>
      </Section>
      <Section title="Regions">
        <Specimen id="display/card" label="Card: default and sm">
          <Card className="w-full">
            <CardHeader>
              <CardTitle>A card</CardTitle>
              <CardDescription>With a header, content and a footer.</CardDescription>
              <CardAction>
                <Button variant="outline" size="xs">
                  Action
                </Button>
              </CardAction>
            </CardHeader>
            <CardContent className="text-sm">The body of the card.</CardContent>
            <CardFooter>
              <Button size="sm">Save</Button>
            </CardFooter>
          </Card>
          <Card size="sm" className="w-full">
            <CardHeader>
              <CardTitle>Small</CardTitle>
              <CardDescription>size="sm"</CardDescription>
            </CardHeader>
          </Card>
        </Specimen>
        <Specimen id="display/empty" label="Empty">
          <Empty className="border border-dashed border-border">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Inbox />
              </EmptyMedia>
              <EmptyTitle>Nothing here yet</EmptyTitle>
              <EmptyDescription>Things you add show up here.</EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button size="sm">Add one</Button>
            </EmptyContent>
          </Empty>
        </Specimen>
        <Specimen id="display/scroll-area" label="ScrollArea">
          <ScrollArea className="h-28 w-full rounded-md border border-border">
            <div className="flex flex-col gap-1 p-2 text-sm">
              {Array.from({ length: 12 }, (_, i) => `Line ${i + 1}`).map((l) => (
                <span key={l}>{l}</span>
              ))}
            </div>
          </ScrollArea>
        </Specimen>
        <Specimen id="display/resizable" label="ResizablePanelGroup">
          <div className="h-28 w-full rounded-md border border-border">
            <ResizablePanelGroup orientation="horizontal">
              <ResizablePanel defaultSize="40" className="grid place-items-center text-sm">
                One
              </ResizablePanel>
              <ResizableHandle withHandle />
              <ResizablePanel className="grid place-items-center text-sm">Two</ResizablePanel>
            </ResizablePanelGroup>
          </div>
        </Specimen>
        <Specimen id="display/collapsible" label="Collapsible (open)">
          <Collapsible defaultOpen className="w-full">
            <CollapsibleTrigger render={<Button variant="ghost" size="sm" />}>
              <Folder /> Details
            </CollapsibleTrigger>
            <CollapsibleContent className="px-2 pt-1 text-sm text-muted-foreground">
              What was folded away.
            </CollapsibleContent>
          </Collapsible>
        </Specimen>
        <Specimen id="display/breadcrumb" label="Breadcrumb and Separator">
          <Breadcrumb>
            <BreadcrumbList>
              <BreadcrumbItem>
                <BreadcrumbLink href="#gallery">Home</BreadcrumbLink>
              </BreadcrumbItem>
              <BreadcrumbSeparator />
              <BreadcrumbItem>
                <BreadcrumbLink href="#gallery">Notes</BreadcrumbLink>
              </BreadcrumbItem>
              <BreadcrumbSeparator />
              <BreadcrumbItem>
                <BreadcrumbPage>Launch</BreadcrumbPage>
              </BreadcrumbItem>
            </BreadcrumbList>
          </Breadcrumb>
          <Separator />
        </Specimen>
      </Section>
      <Section title="Status">
        <Specimen id="display/code-output" label="Code output: normal and compact, scrolling sideways and down" wide>
          <div className="flex w-full min-w-0 flex-col gap-3">
            <CodeOutput label="Tool result">{CODE_SAMPLE}</CodeOutput>
            <CodeOutput label="Tool result, compact" density="compact">
              {CODE_SAMPLE}
            </CodeOutput>
          </div>
        </Specimen>
        <Specimen id="display/status" label="Spinner, Skeleton, Progress">
          <Spinner />
          <div className="flex w-40 flex-col gap-1.5">
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-2/3" />
          </div>
          <Progress value={62} className="w-40" aria-label="62 percent" />
        </Specimen>
        <Specimen id="display/avatar" label="Avatar: sizes and a group">
          <Avatar size="sm">
            <AvatarFallback>AL</AvatarFallback>
          </Avatar>
          <Avatar>
            <AvatarFallback>AL</AvatarFallback>
          </Avatar>
          <Avatar size="lg">
            <AvatarFallback>AL</AvatarFallback>
          </Avatar>
          <AvatarGroup>
            <Avatar>
              <AvatarFallback>A</AvatarFallback>
            </Avatar>
            <Avatar>
              <AvatarFallback>B</AvatarFallback>
            </Avatar>
            <AvatarGroupCount>+3</AvatarGroupCount>
          </AvatarGroup>
        </Specimen>
      </Section>
      <Section
        title="Slice 2: Row grammar & Card wells"
        about="ItemTrailing with inside-radius selected edge and hover/focus actions; CardLead, CardWell (plain and exceptional tone well), Card tone edge, and selected border."
        draft="cw-20261202-0015"
      >
        <Specimen id="display/item-grammar" label="Item: dense, default, selected, trailing, hover actions" wide>
          <ItemGroup density="dense">
            <Item selected>
              <ItemMedia variant="icon">
                <Badge bare tone="attention" aria-hidden="true" />
              </ItemMedia>
              <ItemContent>
                <ItemTitle>Approve production secret rotation</ItemTitle>
                <MetaLine items={["Requests", "High risk", "Held for review"]} />
              </ItemContent>
              <ItemTrailing>
                <Badge tone="attention" size="xs">
                  Needs you
                </Badge>
              </ItemTrailing>
              <ItemActions reveal="hover">
                <IconButton size="icon-xs" label="Row actions" icon={<MoreHorizontal />} />
              </ItemActions>
            </Item>
            <Item>
              <ItemMedia variant="icon">
                <FileText />
              </ItemMedia>
              <ItemContent>
                <ItemTitle>surface-theme-tokens.md</ItemTitle>
                <MetaLine items={["Notes", "Updated by Aeryn"]} />
              </ItemContent>
              <ItemTrailing>14m</ItemTrailing>
              <ItemActions reveal="hover">
                <IconButton size="icon-xs" label="Row actions" icon={<MoreHorizontal />} />
              </ItemActions>
            </Item>
            <Item size="dense">
              <ItemMedia variant="icon">
                <Badge bare tone="success" aria-hidden="true" />
              </ItemMedia>
              <ItemContent>
                <ItemTitle>surface-ui verify</ItemTitle>
              </ItemContent>
              <ItemTrailing>82 files</ItemTrailing>
              <ItemActions reveal="hover">
                <IconButton size="icon-xs" label="Row actions" icon={<MoreHorizontal />} />
              </ItemActions>
            </Item>
          </ItemGroup>
        </Specimen>
        <Specimen
          id="display/card-well-and-tones"
          label="Card: CardLead, CardWell, tone well, tone edge, selected"
          wide
        >
          <div className="grid w-full grid-cols-1 gap-3 @xl:grid-cols-3">
            <Card>
              <CardHeader>
                <div className="flex items-start gap-2.5">
                  <CardLead>
                    <FileText />
                  </CardLead>
                  <div className="min-w-0 flex-1">
                    <CardTitle>Design pilot kit</CardTitle>
                    <CardDescription>
                      <MetaLine items={["Slice 2", "Updated 5m ago"]} />
                    </CardDescription>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                <CardWell>
                  <code className="type-identifier type-label">surface-ui sync && surface-ui verify</code>
                </CardWell>
              </CardContent>
              <CardFooter className="justify-between gap-2">
                <span className="type-label text-muted-foreground">82 files verified</span>
                <Button size="sm" variant="outline">
                  Inspect
                </Button>
              </CardFooter>
            </Card>
            <Card selected>
              <CardHeader>
                <div className="flex items-start gap-2.5">
                  <CardLead>
                    <ShieldAlert />
                  </CardLead>
                  <div className="min-w-0 flex-1">
                    <CardTitle>Workstream release gate</CardTitle>
                    <CardDescription>
                      <MetaLine items={["Surface", "CW-20261202-0015"]} />
                    </CardDescription>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                <CardWell tone="attention" label="Held for your review">
                  Theme tokens and raised borders need visual sign-off at 1280 and 390 before tagging.
                </CardWell>
              </CardContent>
              <CardFooter className="justify-between gap-2">
                <span className="type-label text-muted-foreground">Waiting 12m</span>
                <Button size="sm">Review</Button>
              </CardFooter>
            </Card>
            <Card tone="warning">
              <CardHeader>
                <div className="flex items-start gap-2.5">
                  <CardLead>
                    <AlertTriangle />
                  </CardLead>
                  <div className="min-w-0 flex-1">
                    <CardTitle>Background monitor</CardTitle>
                    <CardDescription>
                      <MetaLine items={["Degraded", "No live agent"]} />
                    </CardDescription>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                <p className="type-body text-muted-foreground">
                  Queued follow-ups stay paused until an agent is assigned to this queue.
                </p>
              </CardContent>
              <CardFooter className="justify-between gap-2">
                <span className="type-label text-muted-foreground">3 queued</span>
                <Button size="sm" variant="outline">
                  Assign
                </Button>
              </CardFooter>
            </Card>
          </div>
        </Specimen>
      </Section>
      <Section
        title="Slice 4: Sidebar, FootLine, ArrivalMarker & ViewHeader"
        about="Resizable hideable Sidebar built on ResizablePanelGroup and OverlayPanel, pinned pane FootLine, held ArrivalMarker, window action-bar FootLine, and compact G2 ViewHeader."
        draft="cw-20261202-0015"
      >
        <Specimen
          id="display/sidebar-and-foot-line"
          label="SidebarLayout (resizable, hideable, overlay/stack narrow), sticky groups, ArrivalMarker, FootLine"
          wide
        >
          <SidebarAndFootLineDemo />
        </Specimen>
      </Section>
      <Section
        title="Slice 5: Widgets on Card & CardWell"
        about="WidgetBoard and Widget composed on Card, CardLead, CardWell, MetaLine, Item, and Badge (sm/md/lg, rows and figures, ready/loading/empty/error, neutral chip contrast on well)."
        draft="cw-20261202-0015"
      >
        <Specimen
          id="display/widgets"
          label="WidgetBoard: Needs you, figure, rows, loading, empty, and error states"
          wide
        >
          <div className="flex w-full flex-col gap-3">
            <WidgetBoard columns={3}>
              <Widget size="md" tone="attention">
                <WidgetHeader
                  icon={<ShieldAlert />}
                  iconTone="attention"
                  title="Needs you"
                  meta={["Requests", "2 waiting"]}
                  openLabel="Open Requests"
                  onOpen={() => {}}
                />
                <WidgetBody>
                  <ItemGroup density="dense">
                    <Item size="dense">
                      <ItemMedia variant="icon">
                        <Badge bare tone="attention" aria-hidden="true" />
                      </ItemMedia>
                      <ItemContent>
                        <ItemTitle>Rotate token broker key</ItemTitle>
                      </ItemContent>
                      <ItemTrailing>
                        <Badge tone="neutral" size="xs">
                          Low risk
                        </Badge>
                      </ItemTrailing>
                    </Item>
                    <Item size="dense">
                      <ItemMedia variant="icon">
                        <Badge bare tone="warning" aria-hidden="true" />
                      </ItemMedia>
                      <ItemContent>
                        <ItemTitle>Tag Surface v0.30</ItemTitle>
                      </ItemContent>
                      <ItemTrailing>28m</ItemTrailing>
                    </Item>
                  </ItemGroup>
                </WidgetBody>
                <WidgetFooter>
                  <WidgetMore count={3} onClick={() => {}} />
                  <Button size="sm">Review next</Button>
                </WidgetFooter>
              </Widget>
              <Widget size="md">
                <WidgetHeader
                  icon={<Inbox />}
                  title="Active runs"
                  meta={["Agents", "Last 24h"]}
                  openLabel="Open Activity"
                  onOpen={() => {}}
                />
                <WidgetBody>
                  <WidgetFigure value="4" detail="2 waiting" label="Running across 3 repos" />
                </WidgetBody>
                <WidgetFooter>
                  <MetaLine items={["0 errors", "Updated now"]} />
                  <Button variant="outline" size="sm">
                    Inspect
                  </Button>
                </WidgetFooter>
              </Widget>
              <Widget size="md">
                <WidgetHeader
                  icon={<FileText />}
                  title="Recent notes"
                  meta={["Notes", "Today"]}
                  openLabel="Open Notes"
                  onOpen={() => {}}
                />
                <WidgetBody>
                  <ItemGroup density="dense">
                    <Item size="dense">
                      <ItemContent>
                        <ItemTitle>Design pilot checklist</ItemTitle>
                      </ItemContent>
                      <ItemTrailing>5m</ItemTrailing>
                    </Item>
                    <Item size="dense">
                      <ItemContent>
                        <ItemTitle>Surface Light contrast audit</ItemTitle>
                      </ItemContent>
                      <ItemTrailing>1h</ItemTrailing>
                    </Item>
                  </ItemGroup>
                </WidgetBody>
                <WidgetFooter>
                  <WidgetMore count={6} onClick={() => {}} />
                  <Button variant="outline" size="sm">
                    New note
                  </Button>
                </WidgetFooter>
              </Widget>
            </WidgetBoard>
            <WidgetBoard columns={3}>
              <Widget size="sm" state="loading">
                <WidgetHeader icon={<Folder />} title="Files" meta={["Workspace", "Syncing"]} />
                <WidgetBody />
              </Widget>
              <Widget size="sm" state="empty">
                <WidgetHeader icon={<Inbox />} title="Drafts" meta={["Workspace", "0 open"]} />
                <WidgetBody
                  emptyMessage="No drafts waiting for review."
                  emptyActionLabel="New draft"
                  onEmptyAction={() => {}}
                />
              </Widget>
              <Widget size="sm" state="error">
                <WidgetHeader icon={<AlertTriangle />} iconTone="destructive" title="Sync status" meta={["Remote"]} />
                <WidgetBody errorMessage="Host did not respond." onRetry={() => {}} />
              </Widget>
            </WidgetBoard>
          </div>
        </Specimen>
      </Section>
      <Section
        title="Slice 6: RecordHeader, InlineEdit & Timeline"
        about="Content-not-forms object header with click-to-edit heading and body (Enter/Esc hints, held-change mark) plus unified Timeline spine with detail wells and folding."
        draft="cw-20261202-0015"
      >
        <Specimen
          id="display/record-and-timeline"
          label="RecordHeader + InlineEdit (heading, multiline, held-change) + Timeline (spine, detail well, fold)"
          wide
        >
          <RecordAndTimelineDemo />
        </Specimen>
      </Section>
      <Section
        title="Slice 8: Board Primitives (SegmentedMeter, ProgressRing, HoverActions, LaneTabs)"
        about="Shared primitives backing Operations Board (06-operations-board): SegmentedMeter, CardProgressRing, CardHoverActions, CardWell edge/compact, and narrow LaneTabs."
        draft="cw-20261202-0015"
      >
        <Specimen
          id="display/board-primitives"
          label="SegmentedMeter, CardProgressRing (planned/partial/complete), CardHoverActions, LaneTabs"
          wide
        >
          <div className="flex w-full flex-col gap-3">
            <LaneTabs label="Sample board lanes">
              <LaneTab count={3}>Planned</LaneTab>
              <LaneTab count={3}>Queued</LaneTab>
              <LaneTab active count={4} tone="attention">
                In flight
              </LaneTab>
              <LaneTab count={1} tone="success">
                Landing
              </LaneTab>
            </LaneTabs>
            <div className="grid w-full grid-cols-1 gap-3 @xl:grid-cols-3">
              <Card size="sm" selected>
                <CardContent className="flex flex-col gap-2">
                  <div className="flex items-start gap-2">
                    <CardProgressRing state="in_progress" done={2} total={5} label="2 of 5 checks" />
                    <div className="min-w-0 flex-1">
                      <div className="type-chrome font-medium text-foreground">Registry as source of truth</div>
                      <Identifier>registry-source-of-truth</Identifier>
                    </div>
                  </div>
                  <CardWell compact tone="attention" label="Held: awaiting a review">
                    Review requested on <Identifier>CW-20261120-0095</Identifier>
                  </CardWell>
                  <div className="flex items-center justify-between gap-2 type-label text-muted-foreground">
                    <span className="font-mono text-foreground tabular-nums">2/5</span>
                    <span className="truncate">Shared Services Lead</span>
                    <span className="tabular-nums">3h</span>
                  </div>
                </CardContent>
              </Card>
              <Card size="sm" tone="warning">
                <CardContent className="flex flex-col gap-2">
                  <div className="flex items-start gap-2">
                    <CardProgressRing state="in_progress" done={1} total={4} label="1 of 4 checks" />
                    <div className="min-w-0 flex-1">
                      <div className="type-chrome font-medium text-foreground">Chat performance on long sessions</div>
                    </div>
                  </div>
                  <CardWell compact tone="warning" label="No live agent for 2 tasks" />
                  <div className="flex items-center justify-between gap-2 type-label text-muted-foreground">
                    <span className="font-mono text-foreground tabular-nums">1/4</span>
                    <span className="truncate">Surface Lead</span>
                    <span className="tabular-nums">1d</span>
                  </div>
                </CardContent>
                <CardHoverActions visible>
                  <Button size="xs" variant="ghost">
                    Request status
                  </Button>
                </CardHoverActions>
              </Card>
              <Card size="sm">
                <CardContent className="flex flex-col gap-2">
                  <div className="flex items-start gap-2">
                    <CardProgressRing state="complete" done={5} total={5} label="All checks passed" />
                    <div className="min-w-0 flex-1">
                      <div className="type-chrome font-medium text-foreground">Agent Lab first build</div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 type-label text-muted-foreground">
                    <span>CHECKS</span>
                    <span className="font-mono text-foreground tabular-nums">2 of 5</span>
                  </div>
                  <SegmentedMeter done={2} total={5} label="2 of 5 checks" />
                  <SegmentedMeter done={3} total={5} hatched={1} tone="warning" label="3 of 5 with 1 expiring" />
                </CardContent>
              </Card>
            </div>
          </div>
        </Specimen>
      </Section>
      <Diff />
    </>
  )
}
