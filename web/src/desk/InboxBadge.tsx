/** The Inbox owns refreshes; the bar hydrates once and follows its unread events. */
import { useEffect, useState } from "react"
import { onConnection, onEvent } from "../sdk/runtime"
import { BarButton } from "./BarButton"
import { moduleApi } from "./moduleApi"
import { desk } from "./store"

type Unread = { unread: number; ready: boolean }

export function InboxBadge() {
  const [unread, setUnread] = useState<number | null>(null)
  useEffect(() => {
    let live = true
    let version = 0
    const apply = (data: Unread) => {
      if (live && data.ready && Number.isInteger(data.unread) && data.unread >= 0) setUnread(data.unread)
    }
    const load = async () => {
      const request = ++version
      try {
        const data = await moduleApi("inbox").get<Unread>("unread")
        if (request === version) apply(data)
      } catch {
        /* Keep the last count while the connection recovers. */
      }
    }
    const off = onEvent("inbox.unread", (ev) => {
      version++ // An event supersedes any initial/reconnect request still in flight.
      apply(ev.data as Unread)
    })
    const disconnected = onConnection((up) => {
      if (up) void load()
    })
    void load()
    return () => {
      live = false
      off()
      disconnected()
    }
  }, [])
  const hasUnread = unread !== null && unread > 0
  const label = unread === null ? "Inbox" : unread > 0 ? `Inbox: ${unread} unread` : "Inbox"
  return (
    <BarButton
      icon="inbox"
      tone={hasUnread ? "attention" : "default"}
      label={label}
      tip={label}
      onClick={() => void desk.open("inbox")}
    />
  )
}
