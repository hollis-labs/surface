/**
 * Send to… on every reference's card and record (Cite's action slot, ../cite/actions.ts), when a
 * module offers somewhere to send it (registerSendTargets): a menu of those targets, by keyboard as
 * well as pointer, each sent only after the confirmation names it (sendWithConfirmation). The
 * desk's dialog host registers it, so the button is drawn only where its confirmation can be.
 */
import { Send } from "lucide-react"
import { useSyncExternalStore } from "react"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { IconButton } from "@/components/ui/icon-button"
import { type CiteActionContext, registerCiteAction } from "../cite/actions.ts"
import { type ObjectRef, sendWithConfirmation } from "../sdk/objectActions"
import { getSendTargetsVersion, onSendTargetsChange, sendDestinationsFor } from "../sdk/send-targets"

/** The reference as the send targets see it. */
function objectOf(ctx: CiteActionContext): ObjectRef {
  return {
    kind: ctx.ref.kind,
    id: ctx.ref.canonical,
    ...(ctx.entity?.title ? { title: ctx.entity.title } : {}),
    ...(ctx.entity?.subtitle ? { subtitle: ctx.entity.subtitle } : {}),
    ...(ctx.url ? { url: ctx.url } : {}),
  }
}

function SendToAction({ ctx, notify }: { ctx: CiteActionContext; notify: (message: string) => void }) {
  useSyncExternalStore(onSendTargetsChange, getSendTargetsVersion)
  const obj = objectOf(ctx)
  const targets = sendDestinationsFor(obj)
  if (!targets.length) return null
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <IconButton variant="chrome-icon" size="icon-xs" data-slot="cite-send-to" label="Send to…" icon={<Send />} />
        }
      />
      <DropdownMenuContent align="start" className="min-w-48">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="truncate">Send {ctx.text} to</DropdownMenuLabel>
          {targets.map(({ identity, target: t }) => (
            <DropdownMenuItem
              key={identity}
              onClick={() => {
                ctx.close()
                void sendWithConfirmation(obj, t, notify, ctx.text)
              }}
            >
              {t.label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Put Send to… on references' cards and records. Returns its removal. */
export function registerSendToCiteAction(notify: (message: string) => void): () => void {
  return registerCiteAction({
    id: "surface.send-to",
    render: (ctx) => <SendToAction ctx={ctx} notify={notify} />,
  })
}
