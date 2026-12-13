import { TimerIcon } from "lucide-react"
import { useEffect, useRef } from "react"
import { Button } from "@/components/ui/button"

/** Fixture controls sit beside the preview so a simulated event never looks like a response. */
export function PreviewLab({
  subject,
  action = "Simulate expiry",
  onSimulate,
}: {
  subject: string
  action?: string
  onSimulate: () => void
}) {
  return (
    <section aria-label={`${subject} lab`} className="flex flex-wrap items-center justify-end gap-x-2">
      <span className="type-label text-muted-foreground">{subject} lab</span>
      <Button variant="ghost" size="sm" type="button" onClick={onSimulate}>
        <TimerIcon data-icon="inline-start" />
        {action}
      </Button>
    </section>
  )
}

/** Both the simulator and Refresh disappear on activation. Follow each one to its replacement,
 * leaving focus alone for fixtures that start in the changed state. */
export function useRefreshFocus<T extends HTMLElement>(stale: boolean) {
  const was = useRef(stale)
  const refresh = useRef<HTMLButtonElement>(null)
  const revision = useRef<T>(null)
  useEffect(() => {
    if (was.current !== stale) (stale ? refresh : revision).current?.focus()
    was.current = stale
  }, [stale])
  return { refresh, revision }
}
