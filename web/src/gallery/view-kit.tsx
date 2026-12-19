import { DownloadIcon, PlusIcon, RefreshCwIcon, SettingsIcon, ShareIcon } from "lucide-react"
import { useRef, useState } from "react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { CardConfirm } from "@/components/ui/card-confirm"
import { CardPrompt } from "@/components/ui/card-prompt"
import { Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog"
import { DockHandle } from "@/components/ui/dock-handle"
import { DropZone } from "@/components/ui/drop-zone"
import { Identifier } from "@/components/ui/identifier"
import { Input } from "@/components/ui/input"
import { InputGroup, InputGroupInput } from "@/components/ui/input-group"
import { Item, ItemContent, ItemDescription, ItemGroup, ItemTitle, NavigationRow } from "@/components/ui/item"
import { Kbd } from "@/components/ui/kbd"
import { KeyValueStrip } from "@/components/ui/key-value-strip"
import { MetaLine } from "@/components/ui/meta-line"
import { Progress } from "@/components/ui/progress"
import { RiskBadge } from "@/components/ui/risk-badge"
import { SectionLabel } from "@/components/ui/section-label"
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import { Text, type TypeRole } from "@/components/ui/text"
import { Toast } from "@/components/ui/toast"
import { Toggle } from "@/components/ui/toggle"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { ViewHeader } from "@/components/ui/view-header"
import { ViewToolbar } from "@/components/ui/view-toolbar"
import { WindowScope } from "@/components/ui/window-scope"
import { NearbyChooser } from "../sdk/nearby"
import { EvidenceSpecimens } from "./evidence"
import { Section, Specimen } from "./Specimen"

const tones = ["neutral", "success", "warning", "info", "attention", "destructive"] as const
function OverlayWindow({ name }: { name: string }) {
  const [container, setContainer] = useState<HTMLDivElement | null>(null)
  const [count, setCount] = useState(0)
  return (
    <div
      ref={setContainer}
      data-testid={`window-${name}`}
      className="relative min-h-80 min-w-0 flex-1 overflow-hidden border p-3"
    >
      <WindowScope container={container}>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => setCount(count + 1)}>
            {name} count {count}
          </Button>
          <Dialog>
            <DialogTrigger render={<Button variant="outline" />}>{name} modal</DialogTrigger>
            <DialogContent width="sm">
              <DialogTitle>{name} local dialog</DialogTitle>
              <Input aria-label={`${name} dialog input`} />
              <Button>Confirm</Button>
            </DialogContent>
          </Dialog>
          <Dialog modal={false}>
            <DialogTrigger render={<Button variant="outline" />}>{name} nonmodal</DialogTrigger>
            <DialogContent width="sm">
              <DialogTitle>{name} nonmodal detail</DialogTitle>
              <Input aria-label={`${name} detail input`} />
            </DialogContent>
          </Dialog>
          <Sheet>
            <SheetTrigger render={<Button variant="outline" />}>{name} sheet</SheetTrigger>
            <SheetContent width="sm" responsiveSide="right-to-bottom">
              <SheetTitle>{name} local sheet</SheetTitle>
              <Input aria-label={`${name} sheet input`} />
            </SheetContent>
          </Sheet>
        </div>
      </WindowScope>
    </div>
  )
}
function SimultaneousOverlays() {
  const [container, setContainer] = useState<HTMLDivElement | null>(null)
  const [first, setFirst] = useState(false)
  const [second, setSecond] = useState(false)
  const suppliedRef = useRef<HTMLDivElement>(null)
  return (
    <div ref={setContainer} data-testid="stack-owner" className="relative min-h-80 w-full overflow-hidden border p-3">
      <WindowScope container={container}>
        <Button
          onClick={() => {
            setFirst(true)
            setSecond(true)
          }}
        >
          Open two together
        </Button>
        <Dialog open={first} onOpenChange={setFirst}>
          <DialogContent ref={suppliedRef} data-testid="stack-first">
            <DialogTitle>First overlay</DialogTitle>
            <Input aria-label="First overlay input" />
            <DialogClose render={<Button />}>Close first overlay</DialogClose>
          </DialogContent>
        </Dialog>
        <Dialog open={second} onOpenChange={setSecond}>
          <DialogContent data-testid="stack-second">
            <DialogTitle>Top overlay</DialogTitle>
            <Input aria-label="Top overlay input" />
            <DialogClose render={<Button />}>Close top overlay</DialogClose>
          </DialogContent>
        </Dialog>
      </WindowScope>
    </div>
  )
}
function FailureCard({ other = false }: { other?: boolean }) {
  const [attempts, setAttempts] = useState(0)
  const [submitted, setSubmitted] = useState(false)
  return (
    <div data-testid={other ? "other-failure" : "standard-failure"} className="w-full">
      <CardPrompt
        title={other ? "Other response failure" : "Standard response failure"}
        question="Your response"
        state={submitted ? "submitted" : "open"}
        allowOther={other}
        onRespond={async () => {
          setAttempts(attempts + 1)
          await new Promise((resolve) => setTimeout(resolve, 30))
          if (attempts === 0) throw new Error("Fixture service unavailable")
          setSubmitted(true)
        }}
      />
      <span data-testid="attempts" className="type-meta">
        Attempts: {attempts}
      </span>
    </div>
  )
}
function LinkRowExample() {
  const [dragging, drag] = useState(false)
  const [result, report] = useState("Drag the link or choose Route.")
  return (
    <>
      <NavigationRow
        href="#field-guide"
        draggable
        onClick={(event) => {
          event.preventDefault()
          report("Field guide opened.")
        }}
        onDragStart={(event) => {
          event.dataTransfer.setData("text/plain", "Field guide")
          event.dataTransfer.effectAllowed = "copy"
          drag(true)
        }}
        onDragEnd={() => drag(false)}
        actions={
          <NearbyChooser
            iconOnly
            label="Route field guide"
            presentation="tiles"
            nativeDrag={dragging}
            targets={[
              { id: "reading", label: "Reading list" },
              { id: "archive", label: "Archive" },
            ]}
            onChoose={(target) => report(`Selected ${target.label}.`)}
          />
        }
      >
        Field guide
      </NavigationRow>
      <Text variant="chrome" tone="muted" role="status">
        {result}
      </Text>
    </>
  )
}

export function ViewKit() {
  const [selected, setSelected] = useState(0)
  const [destination, setDestination] = useState("General")
  return (
    <div className="flex flex-col gap-4">
      <Section title="Type roles and variants">
        <Specimen id="view-kit/type-roles" label="Semantic roles preserve HTML meaning" wide>
          <div className="flex w-full flex-col gap-2">
            {(["meta", "label", "chrome", "body", "title", "heading", "reading"] as TypeRole[]).map((role) => (
              <Text as="p" key={role} variant={role}>
                The {role} role: readable text with <Identifier>record/example-001</Identifier>.
              </Text>
            ))}
            <SectionLabel>Eyebrow section label</SectionLabel>
          </div>
        </Specimen>
        <Specimen id="view-kit/control-geometry" label="Default and compact control geometry">
          <div className="flex w-full flex-col gap-2">
            <Input aria-label="Default input" placeholder="Default input" />
            <InputGroup controlSize="xs">
              <InputGroupInput aria-label="Grouped compact input" placeholder="Compact group" />
            </InputGroup>
            <div className="flex flex-wrap items-center gap-2">
              <Badge>Default badge</Badge>
              <Kbd>Enter</Kbd>
              <Toggle size="xs" aria-label="Pin item">
                Pin
              </Toggle>
              <RiskBadge level="low" />
              <RiskBadge level="medium" />
              <RiskBadge level="high" />
            </div>
            <Progress value={40} aria-label="Default progress" />
            <Tooltip>
              <TooltipTrigger render={<Button size="xs" variant="outline" />}>Focus for hint</TooltipTrigger>
              <TooltipContent density="compact">Keyboard and pointer hint</TooltipContent>
            </Tooltip>
          </div>
        </Specimen>
      </Section>
      <Section title="Shared view composition">
        <Specimen
          id="view-kit/view-toolbar"
          label="View toolbar: one primary action, named icon actions, overflow"
          wide
        >
          <div className="flex w-full min-w-0 flex-col gap-4">
            <ViewToolbar
              primaryAction={{ id: "new", label: "New record", icon: <PlusIcon />, onSelect: () => {} }}
              actions={[
                { id: "refresh", label: "Refresh", icon: <RefreshCwIcon />, onSelect: () => {} },
                { id: "share", label: "Share", icon: <ShareIcon />, onSelect: () => {} },
                { id: "download", label: "Download", icon: <DownloadIcon />, onSelect: () => {}, disabled: true },
              ]}
            >
              <span className="type-chrome text-muted-foreground">12 records</span>
            </ViewToolbar>
            <ViewToolbar
              inline
              primaryAction={{ id: "save", label: "Saving", onSelect: () => {}, pending: true }}
              actions={[{ id: "settings", label: "Settings", icon: <SettingsIcon />, onSelect: () => {} }]}
            />
          </div>
        </Specimen>
        <Specimen id="view-kit/view-header" label="Header with responsive action overflow" wide>
          <div className="w-full">
            <ViewHeader
              title="Registry records"
              description="Shared structure with a single named primary action."
              primaryAction={{ id: "new", label: "New record", icon: <PlusIcon />, onSelect() {} }}
              actions={[
                { id: "refresh", label: "Refresh records", icon: <RefreshCwIcon />, onSelect() {} },
                { id: "settings", label: "Settings", icon: <SettingsIcon />, onSelect() {} },
              ]}
            />
            <SectionLabel trailing={<Badge size="xs">3</Badge>}>Recent records</SectionLabel>
            <MetaLine items={["Updated just now", "3 records"]} />
            <KeyValueStrip
              items={[
                { id: "owner", label: "Owner", value: "Surface" },
                { id: "state", label: "State", value: "Ready" },
              ]}
            />
          </div>
        </Specimen>
        <Specimen id="view-kit/item-dense" label="Dense native interactive rows">
          <ItemGroup density="dense">
            {[
              "Selected record",
              "A record with a longer description",
              "A third record whose title is long enough to wrap in a narrow window",
            ].map((title, index) => (
              <Item
                key={title}
                as="button"
                size="dense"
                selected={selected === index}
                onClick={() => setSelected(index)}
              >
                <ItemContent>
                  <ItemTitle>{title}</ItemTitle>
                  {index === 1 && (
                    <ItemDescription>
                      Multiline descriptions expand without clipping or a fixed row height.
                    </ItemDescription>
                  )}
                </ItemContent>
              </Item>
            ))}
          </ItemGroup>
        </Specimen>
        <Specimen id="view-kit/navigation-row" label="Settings navigation">
          <nav aria-label="Example destinations" className="flex max-w-64 flex-col gap-1">
            {["General", "Sharing", "Downloads"].map((title, i) => {
              const Lead = [SettingsIcon, ShareIcon, DownloadIcon][i]
              return (
                <NavigationRow
                  key={title}
                  lead={<Lead size={15} />}
                  selected={destination === title}
                  detail={["Appearance and language", "People with access", "Unavailable offline"][i]}
                  onClick={() => setDestination(title)}
                  disabled={i === 2}
                >
                  {title}
                </NavigationRow>
              )
            })}
            <LinkRowExample />
          </nav>
        </Specimen>
        <Specimen id="view-kit/compact-controls" label="Compact controls">
          <Input controlSize="xs" aria-label="Compact input" placeholder="Filter records" />
          <Kbd size="xs">⌘ K</Kbd>
          <Button size="xs">Action</Button>
          <Button size="xs" disabled>
            Disabled
          </Button>
          <DockHandle side="left" expanded onToggle={() => {}} label="Collapse details" />
        </Specimen>
        <Specimen id="view-kit/status-tones" label="Semantic status and progress">
          <div className="flex w-full flex-col gap-2">
            {tones.map((tone) => (
              <div key={tone} className="flex items-center gap-2">
                <Badge size="xs" tone={tone} dot>
                  {tone}
                </Badge>
                <Progress className="flex-1" value={60} tone={tone} density="compact" />
              </div>
            ))}
            <div className="flex items-center gap-2">
              <Badge size="xs" tone="primary" dot>
                primary
              </Badge>
              <Badge variant="outline" size="xs" tone="primary">
                proposed
              </Badge>
            </div>
          </div>
        </Specimen>
        <Specimen id="view-kit/card-confirm-inline" label="Inline answerable card">
          <CardConfirm
            density="inline"
            title="Confirm action"
            body="The same validation and answer path in a compact frame."
            state="open"
            onRespond={() => {}}
          />
        </Specimen>
        <Specimen id="view-kit/feedback" label="Renderer-only feedback">
          <div className="flex w-full flex-col gap-2">
            <Toast title="Saved" description="Your record is ready." tone="success" onDismiss={() => {}} />
            {(["idle", "dragging", "accepted", "rejected", "busy"] as const).map((state) => (
              <DropZone key={state} state={state} label={`Upload: ${state}`} onFiles={() => {}} />
            ))}
          </div>
        </Specimen>
      </Section>
      <Section title="Response failure and retry">
        <Specimen id="view-kit/response-rejected" label="Rejected standard response retains input">
          <FailureCard />
        </Specimen>
        <Specimen id="view-kit/response-rejected-other" label="Rejected Other response retains input">
          <FailureCard other />
        </Specimen>
      </Section>
      <EvidenceSpecimens />
      <Section
        title="Window overlay boundaries"
        about="Open one window’s dialog, then use its sibling. Escape affects the active scope."
      >
        <Specimen id="view-kit/window-scope-stacked" label="Two modals opened together; only the top is active" wide>
          <SimultaneousOverlays />
        </Specimen>
        <Specimen id="view-kit/window-scope-siblings" label="Two independent window owners" wide>
          <div className="flex w-full flex-col gap-3 md:flex-row">
            <OverlayWindow name="A" />
            <OverlayWindow name="B" />
          </div>
        </Specimen>
      </Section>
    </div>
  )
}
