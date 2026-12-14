/** The three opt-in cards with long unbroken words at 200% browser zoom, as one specimen: a 390 px column drawn at
 * zoom 2 gives the cards 195 CSS px, the narrowest width they are checked at. Synthetic content; nothing is sent. */
import { HandoffExample } from "./handoff"
import { PermissionExample } from "./permission"
import { RequestExample } from "./request"
import { Section, Specimen } from "./Specimen"

const LONG = "ReviewTheCitePreviewBuildOutputInTheIsolatedPreviewDirectoryBeforeAnythingIsPublishedAnywhere"

export function LargeText() {
  return (
    <Section
      title="Large text and long words"
      about="The permission card, the grouped request and the handoff card at 200% zoom with a long unbroken message: nothing runs off the side and every action stays reachable. Simulated content."
    >
      <Specimen id="cards/opt-in-cards-zoomed" label="the three cards at 200% zoom, with long words in the messages">
        <div className="w-97.5 overflow-hidden">
          <div className="flex flex-col gap-3" style={{ zoom: 2 }}>
            <PermissionExample decision="allow" message={LONG} />
            <RequestExample phase="sent" message={LONG} />
            <HandoffExample panel="review" message={LONG} />
          </div>
        </div>
      </Specimen>
    </Section>
  )
}
