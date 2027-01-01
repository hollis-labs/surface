/** Actions and inputs: every variant and size, and their states. */
import { Bell, Bold, Inbox, Italic, Mail, Plus, Search, Underline } from "lucide-react"
import { useState } from "react"
import { Badge } from "@/components/ui/badge"
import { BarButton } from "@/components/ui/bar-button"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group"
import { Kbd, KbdGroup } from "@/components/ui/kbd"
import { Label } from "@/components/ui/label"
import { RangeControl } from "@/components/ui/range-control"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { TextEditor } from "@/components/ui/text-editor"
import { Textarea } from "@/components/ui/textarea"
import { Toggle } from "@/components/ui/toggle"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { Section, Specimen } from "./Specimen"

function Sliders() {
  const [volume, v] = useState(60)
  const [zoom, z] = useState(125)
  const [width, w] = useState(2)
  return (
    <div className="flex min-w-0 w-full max-w-sm flex-col gap-3">
      <RangeControl label="Volume" min={0} max={100} value={volume} onValueChange={v} format={(n) => `${n}%`} />
      <RangeControl label="Zoom" min={25} max={400} step={25} value={zoom} onValueChange={z} format={(n) => `${n}%`} />
      <RangeControl
        label="Stroke width"
        min={0.5}
        max={12}
        step={0.5}
        value={width}
        onValueChange={w}
        format={(n) => `${n} px`}
      />
    </div>
  )
}
const VARIANTS = ["default", "outline", "secondary", "ghost", "destructive", "link", "choice"] as const
const SIZES = ["xs", "sm", "default", "lg"] as const
const ICON_SIZES = ["icon-xs", "icon-sm", "icon", "icon-lg"] as const
const FRUIT = [
  { value: "apple", label: "Apple" },
  { value: "pear", label: "Pear" },
  { value: "plum", label: "Plum" },
]

export function Controls() {
  return (
    <>
      <Section title="Button" about="variant × size; icon sizes; disabled.">
        {VARIANTS.map((v) => (
          <Specimen key={v} id={`controls/button-${v}`} label={`variant="${v}"`}>
            {SIZES.map((s) => (
              <Button key={s} variant={v} size={s}>
                {s}
              </Button>
            ))}
            <Button variant={v} disabled>
              disabled
            </Button>
            {v === "choice" && (
              <div role="radiogroup" aria-label="Choices" className="flex w-64 max-w-full flex-col gap-1.5">
                <Button variant="choice" role="radio" aria-checked={false}>
                  <span className="flex min-w-0 flex-col">
                    <span>Left</span>
                    <span className="type-meta text-muted-foreground">Beside the draft</span>
                  </span>
                </Button>
                <Button variant="choice" role="radio" aria-checked>
                  <span className="flex min-w-0 flex-col">
                    <span>Open the browser below the draft, keeping the notes in view while it loads</span>
                    <span className="type-meta text-muted-foreground">
                      A long label that wraps, with a description under it
                    </span>
                  </span>
                </Button>
              </div>
            )}
          </Specimen>
        ))}
        <Specimen id="controls/button-icon-sizes" label="icon sizes, with an icon and text">
          {ICON_SIZES.map((s) => (
            <Button key={s} variant="outline" size={s} aria-label={s}>
              <Plus />
            </Button>
          ))}
          <Button>
            <Mail /> With icon
          </Button>
        </Specimen>
      </Section>
      <Section title="Badge and Kbd">
        <Specimen id="controls/badge-variants" label="Badge variants">
          {(["default", "secondary", "outline", "destructive", "ghost", "link"] as const).map((v) => (
            <Badge key={v} variant={v}>
              {v}
            </Badge>
          ))}
        </Specimen>
        <Specimen id="controls/badge-bare-dot" label="Badge bare dot (state marks)">
          {(["neutral", "success", "warning", "info", "attention", "destructive"] as const).map((tone) => (
            <span key={tone} className="inline-flex items-center gap-1.5 type-chrome text-foreground">
              <Badge bare tone={tone} aria-hidden="true" />
              <span>{tone}</span>
            </span>
          ))}
        </Specimen>
        <Specimen id="controls/bar-button" label="Bar button: rest, on, pressed, attention and info tones, disabled">
          <BarButton label="Inbox" icon={<Inbox />} shortcut="G I" />
          <BarButton label="Inbox, shown" icon={<Inbox />} on />
          <BarButton label="Notifications, pressed" icon={<Bell />} pressed />
          <BarButton label="Notifications, needs you" icon={<Bell />} tone="attention" />
          <BarButton label="Mail, new" icon={<Mail />} tone="info" />
          <BarButton label="Search, disabled" icon={<Search />} disabled />
        </Specimen>
        <Specimen id="controls/kbd" label="Kbd">
          <Kbd>⌘K</Kbd>
          <KbdGroup>
            <Kbd>Shift</Kbd>
            <Kbd>Enter</Kbd>
          </KbdGroup>
        </Specimen>
      </Section>
      <Section title="Text entry">
        <Specimen id="controls/range-control" label="Stepped ranges">
          <Sliders />
        </Specimen>
        <Specimen id="controls/input-states" label="Input: default, disabled, invalid">
          <Input placeholder="Placeholder" aria-label="default" />
          <Input placeholder="Disabled" disabled aria-label="disabled" />
          <Input defaultValue="Not an email" aria-invalid aria-label="invalid" />
        </Specimen>
        <Specimen id="controls/input-group" label="InputGroup">
          <InputGroup>
            <InputGroupAddon>
              <Search />
            </InputGroupAddon>
            <InputGroupInput placeholder="Search" aria-label="Search" />
            <InputGroupAddon align="inline-end">
              <InputGroupButton>Go</InputGroupButton>
            </InputGroupAddon>
          </InputGroup>
        </Specimen>
        <Specimen id="controls/textarea" label="Textarea">
          <Textarea placeholder="Write something" aria-label="Textarea" />
        </Specimen>
        <Specimen id="controls/text-editor" label="TextEditor (a document's source)">
          <div className="h-24 w-full rounded-md border border-border">
            <TextEditor aria-label="Source" defaultValue={"# A heading\n\nSome **Markdown**, in the monospace face."} />
          </div>
        </Specimen>
        <Specimen id="controls/field" label="Field: label, description, error" wide>
          <Field>
            <FieldLabel htmlFor="g-name">Name</FieldLabel>
            <Input id="g-name" placeholder="Ada" />
            <FieldDescription>What the agent calls you.</FieldDescription>
          </Field>
          <Field data-invalid="true">
            <FieldLabel htmlFor="g-mail">Email</FieldLabel>
            <Input id="g-mail" defaultValue="ada@" aria-invalid />
            <FieldError>That is not a whole address.</FieldError>
          </Field>
        </Specimen>
      </Section>
      <Section title="Choices">
        <Specimen id="controls/select" label="Select: default, sm, disabled">
          <Select defaultValue="pear" items={FRUIT}>
            <SelectTrigger aria-label="Fruit">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {FRUIT.map((f) => (
                <SelectItem key={f.value} value={f.value}>
                  {f.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select defaultValue="plum" items={FRUIT}>
            <SelectTrigger size="sm" aria-label="Fruit, small">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {FRUIT.map((f) => (
                <SelectItem key={f.value} value={f.value}>
                  {f.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select disabled items={FRUIT}>
            <SelectTrigger aria-label="Fruit, disabled">
              <SelectValue placeholder="Disabled" />
            </SelectTrigger>
            <SelectContent />
          </Select>
        </Specimen>
        <Specimen id="controls/checkbox-switch" label="Checkbox and Switch: off, on, disabled">
          <Label className="gap-2">
            <Checkbox /> off
          </Label>
          <Label className="gap-2">
            <Checkbox defaultChecked /> on
          </Label>
          <Label className="gap-2">
            <Checkbox disabled /> disabled
          </Label>
          <Switch aria-label="off" />
          <Switch defaultChecked aria-label="on" />
          <Switch disabled aria-label="disabled" />
        </Specimen>
        <Specimen id="controls/toggle" label="Toggle and ToggleGroup (default, outline, sm)">
          <Toggle aria-label="Bold" defaultPressed>
            <Bold />
          </Toggle>
          <ToggleGroup defaultValue={["bold"]} aria-label="Style">
            <ToggleGroupItem value="bold" aria-label="Bold">
              <Bold />
            </ToggleGroupItem>
            <ToggleGroupItem value="italic" aria-label="Italic">
              <Italic />
            </ToggleGroupItem>
            <ToggleGroupItem value="underline" aria-label="Underline">
              <Underline />
            </ToggleGroupItem>
          </ToggleGroup>
          <ToggleGroup variant="outline" size="sm" spacing={0} defaultValue={["review"]} aria-label="Mode">
            <ToggleGroupItem value="review">Review</ToggleGroupItem>
            <ToggleGroupItem value="edit">Edit</ToggleGroupItem>
            <ToggleGroupItem value="compare">Compare</ToggleGroupItem>
          </ToggleGroup>
        </Specimen>
        <Specimen id="controls/tabs" label="Tabs: default and line">
          <Tabs defaultValue="one">
            <TabsList>
              <TabsTrigger value="one">One</TabsTrigger>
              <TabsTrigger value="two">Two</TabsTrigger>
              <TabsTrigger value="three" disabled>
                Three
              </TabsTrigger>
            </TabsList>
            <TabsContent value="one" className="pt-2 text-sm text-muted-foreground">
              The first tab's content.
            </TabsContent>
          </Tabs>
          <Tabs defaultValue="two">
            <TabsList variant="line">
              <TabsTrigger value="one">One</TabsTrigger>
              <TabsTrigger value="two">Two</TabsTrigger>
            </TabsList>
          </Tabs>
        </Specimen>
      </Section>
    </>
  )
}
