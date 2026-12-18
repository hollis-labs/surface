import { ArrowUpRight } from "lucide-react"
import type { ComponentProps, ReactElement } from "react"
import { Button } from "@/components/ui/button"
import { CiteCard } from "@/components/ui/cite-card"
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@/components/ui/hover-card"

type ReferenceProps = {
  record: Omit<ComponentProps<typeof CiteCard>, "actions">
  inspect: () => void
  compare?: () => void
}

/** The caller binds the visible edition and the routes it can actually handle.
 * A preview never fetches another record or infers access from its kind. */
export function ReferenceInspector({ record, inspect, compare }: ReferenceProps) {
  return (
    <CiteCard
      {...record}
      actions={
        <>
          <Button variant="ghost" size="sm" onClick={inspect}>
            Inspect
          </Button>
          {compare && (
            <Button variant="ghost" size="sm" onClick={compare}>
              <ArrowUpRight />
              Compare
            </Button>
          )}
        </>
      }
    />
  )
}

/** With a trigger, project the same inspector into the host's themed portal.
 * Without it the block is visible inline, including on touch screens. */
export function ReferenceBlock({
  trigger,
  popup,
  ...props
}: ReferenceProps & {
  trigger?: ReactElement
  popup?: Pick<ComponentProps<typeof HoverCardContent>, "style" | "className" | "align">
}) {
  if (!trigger) return <ReferenceInspector {...props} />
  return (
    <HoverCard>
      <HoverCardTrigger render={trigger} />
      <HoverCardContent align="end" className="w-80" {...popup}>
        <ReferenceInspector {...props} />
      </HoverCardContent>
    </HoverCard>
  )
}
