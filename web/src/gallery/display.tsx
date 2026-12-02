/** Showing things: rows, tables, cards, regions, status, diffs. */
import { AlertTriangle, ChevronRight, FileText, Folder, Inbox, MoreHorizontal, ShieldAlert } from "lucide-react"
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
  CardLead,
  CardTitle,
  CardWell,
} from "@/components/ui/card"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { IconButton } from "@/components/ui/icon-button"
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
import { MetaLine } from "@/components/ui/meta-line"
import { Progress } from "@/components/ui/progress"
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable"
import { ScrollArea } from "@/components/ui/scroll-area"
import { Separator } from "@/components/ui/separator"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Diff } from "./diff"
import { Section, Specimen } from "./Specimen"

const ROWS = [
  { name: "notes", kind: "module", state: "running" },
  { name: "drafts", kind: "module", state: "running" },
  { name: "builder", kind: "module", state: "stopped" },
]

export function Display() {
  return (
    <>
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
                <ItemDescription>
                  <MetaLine items={["Requests", "High risk", "Held for review"]} />
                </ItemDescription>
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
                <ItemDescription>
                  <MetaLine items={["Notes", "Updated by Aeryn"]} />
                </ItemDescription>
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
                  <CardLead tone="attention">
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
                  <CardLead tone="warning">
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
      <Diff />
    </>
  )
}
