/** The permission card: the real component, drawn from fixtures. All content here is simulated for review.
 * Nothing is granted or sent: Allow once and Decline only record an outcome on the card itself, with the one
 * optional message the person typed. Simulate expiry and Try again exist for the demo. */
import { CheckIcon, CircleCheckIcon, CircleXIcon, RotateCcwIcon } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  PermissionCard,
  PermissionCardActions,
  PermissionCardBody,
  PermissionCardDescription,
  PermissionCardFooter,
  PermissionCardOutcome,
  PermissionCardScope,
  PermissionCardSender,
  PermissionCardTitle,
} from "@/components/ui/permission-card"
import { Textarea } from "@/components/ui/textarea"
import { usePressGuard } from "./guards"
import { PreviewLab, useRefreshFocus } from "./PreviewLab"
import { Section, Specimen } from "./Specimen"

type Decision = "allow" | "decline" | null

/** The example request, with its own small state: expired or not, the optional message, and the decision. The
 * message goes with either decision. Enter in it adds a line; only Decline or Allow once decides. After a decision
 * focus moves to the outcome; Try again returns it to the message. */
export function PermissionExample({
  decision: initialDecision = null,
  message: initialMessage = "",
  expired: initialExpired = false,
}: {
  decision?: Decision
  message?: string
  expired?: boolean
}) {
  const [decision, setDecision] = useState<Decision>(initialDecision)
  const [message, setMessage] = useState(initialMessage)
  const [expired, setExpired] = useState(initialExpired)
  const { refresh, revision } = useRefreshFocus<HTMLParagraphElement>(expired)
  const [rev, setRev] = useState(1)
  const [decided, setDecided] = useState<Decision>(initialDecision)
  // Focus moves to the outcome only after the person decides here; a card drawn already decided leaves focus alone.
  const [focusOutcome, setFocusOutcome] = useState(false)
  const field = useRef<HTMLTextAreaElement>(null)
  const { protectFocus, guard } = usePressGuard()
  const was = useRef(initialDecision)
  useEffect(() => {
    if (was.current && !decision) field.current?.focus()
    was.current = decision
  }, [decision])
  const destination = rev === 1 ? "the isolated preview directory" : `the isolated preview/r${rev} directory`
  const decide = (d: Exclude<Decision, null>) => {
    if (expired || decision) return
    setDecided(d)
    setFocusOutcome(true)
    setDecision(d)
  }
  return (
    <>
      <PermissionCard aria-label="Permission request SUR-184" {...guard}>
        <PermissionCardSender
          agent={2}
          name="Nova"
          status="Permission requested"
          details={["Cite previews", "SUR-184", "studio-02"]}
        />
        {decision ? (
          <PermissionCardOutcome
            focusOnMount={focusOutcome}
            icon={decided === "allow" ? <CircleCheckIcon /> : <CircleXIcon />}
            title={decided === "allow" ? "Allowed once" : "Declined"}
            note="Recorded in this preview only. No permission was granted and nothing left this page."
            details={[
              { label: "Request", value: "Allow a preview build?" },
              { label: "Scope", value: `One build on studio-02 · r${rev} · Writes only to ${destination}` },
              { label: "Expiry", value: "Was valid when decided" },
              {
                label: "Your message to Nova",
                value: message.trim() ? <span className="whitespace-pre-line">{message.trim()}</span> : "None",
              },
            ]}
            action={
              <Button
                variant="outline"
                size="control"
                onClick={() => {
                  protectFocus()
                  setFocusOutcome(false)
                  setDecision(null)
                  setMessage("")
                  setExpired(false)
                }}
              >
                <RotateCcwIcon data-icon="inline-start" />
                Try again
              </Button>
            }
          />
        ) : (
          <>
            <PermissionCardBody>
              <PermissionCardTitle>Allow a preview build?</PermissionCardTitle>
              <PermissionCardDescription>
                Run the Cite preview on studio-02 once. No publication or production changes.
              </PermissionCardDescription>
              {rev > 1 ? (
                <p ref={revision} tabIndex={-1} role="status" className="mt-2 type-body text-attention">
                  <strong>Revised scope · r{rev}</strong> — Writes are now restricted to {destination}. Review the new
                  location before deciding.
                </p>
              ) : (
                <p className="mt-2 type-body text-foreground">Writes only to {destination}.</p>
              )}
              <PermissionCardScope
                scope="One build"
                detail={`r${rev}`}
                expiry={
                  <Badge variant="secondary" size="xs" tone={expired ? "attention" : "success"} dot>
                    {expired ? "Expired" : "Expires in 10 min"}
                  </Badge>
                }
              />
              {expired && (
                <p role="alert" className="mt-3 type-body text-attention">
                  Permission expired. Refresh the request before deciding.
                </p>
              )}
            </PermissionCardBody>
            <PermissionCardFooter aria-label="Your decision">
              <Textarea
                ref={field}
                rows={1}
                className="min-h-10"
                aria-label="Optional message for Nova, sent with either decision"
                placeholder="Add a message for Nova… (optional)"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
              />
              <PermissionCardActions
                extra={
                  expired && (
                    <Button
                      ref={refresh}
                      type="button"
                      variant="outline"
                      size="control"
                      onClick={() => {
                        setRev((r) => r + 1)
                        setExpired(false)
                      }}
                    >
                      Refresh request
                    </Button>
                  )
                }
              >
                <Button
                  type="button"
                  variant="outline"
                  size="control"
                  disabled={expired}
                  onClick={() => decide("decline")}
                >
                  Decline
                </Button>
                <Button type="button" size="control" disabled={expired} onClick={() => decide("allow")}>
                  <CheckIcon data-icon="inline-start" />
                  Allow once
                </Button>
              </PermissionCardActions>
            </PermissionCardFooter>
          </>
        )}
      </PermissionCard>
      {!decision && !expired && <PreviewLab subject="Permission" onSimulate={() => setExpired(true)} />}
    </>
  )
}

export function Permission() {
  return (
    <Section
      title="Permission card"
      about="A compact request for permission, drawn in place. Allow once and Decline only record an outcome on the card, with the optional message; nothing is granted or sent. Simulated content."
    >
      <Specimen id="cards/permission-card" label="asking">
        <div className="w-full max-w-lg">
          <PermissionExample />
        </div>
      </Specimen>
      <Specimen id="cards/permission-card-expired" label="expired: decisions off until refreshed">
        <div className="w-full max-w-lg">
          <PermissionExample expired />
        </div>
      </Specimen>
      <Specimen id="cards/permission-card-allowed" label="allowed once, with a message">
        <div className="w-full max-w-lg">
          <PermissionExample decision="allow" message="Keep it to the preview directory." />
        </div>
      </Specimen>
      <Specimen id="cards/permission-card-declined" label="declined, with a message">
        <div className="w-full max-w-lg">
          <PermissionExample decision="decline" message="Not today: wait for the review." />
        </div>
      </Specimen>
      <Specimen id="cards/permission-card-narrow" label="in a phone-width column">
        <div className="w-full max-w-sm">
          <PermissionExample />
        </div>
      </Specimen>
    </Section>
  )
}
