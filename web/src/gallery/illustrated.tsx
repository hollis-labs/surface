import { BookOpen, Library, MapPin, Settings } from "lucide-react"
import { useState } from "react"
import { EditorialAction, EditorialBar, EditorialSidebar } from "@/components/ui/editorial-bar"
import { IllustratedColumns, IllustratedCover } from "@/components/ui/illustrated-cover"
import { IllustratedHeading, IllustratedItem } from "@/components/ui/illustrated-item"
import { Text } from "@/components/ui/text"

export function IllustratedSpecimen() {
  const [section, select] = useState("Island walks")
  const home = () => select("Island walks")
  const selectRoute = () => select("Walking routes")
  return (
    <div className="@container w-full min-w-0">
      <EditorialBar mark={<Library />} title="Field library" onHome={home}>
        <EditorialAction aria-label="Preferences" onClick={() => select("Preferences")}>
          <Settings />
        </EditorialAction>
        <EditorialAction emphasis="filled" onClick={selectRoute}>
          Browse
        </EditorialAction>
      </EditorialBar>
      <IllustratedCover
        title={section}
        caption={section === "Island walks" ? "Field notes" : "Back to field notes"}
        icon={<BookOpen />}
        onBack={section !== "Island walks" ? home : undefined}
        summary="The old coast path follows the tide from the salt marsh to the northern cliffs."
        actions={[{ label: "Settings", icon: <Settings />, onSelect: () => select("Settings") }]}
      />
      <IllustratedColumns
        aside={
          <div className="h-96">
            <EditorialSidebar
              label="Collections"
              search={{ label: "Search", onSelect: () => select("Search") }}
              shortcuts={
                <>
                  <IllustratedItem variant="tile" title="Archive" onSelect={() => select("Archive")} />
                  <IllustratedItem variant="tile" title="Prints" disabled onSelect={() => select("Prints")} />
                </>
              }
            >
              <IllustratedHeading title="Collections" />
              <IllustratedItem
                variant="thumbnail"
                title="Old railway"
                icon={<MapPin />}
                detail="Inland trails"
                meta="Updated yesterday"
                onSelect={() => select("Old railway")}
              />
              <IllustratedItem
                variant="banner"
                title="Island walks"
                current={section === "Island walks"}
                detail="Coast paths"
                onSelect={home}
              />
            </EditorialSidebar>
          </div>
        }
      >
        <IllustratedItem
          variant="feature"
          title="Shoreline"
          caption="Route"
          detail="Low tide only"
          onSelect={() => select("Shoreline")}
        />
        <nav aria-label="Routes">
          <IllustratedHeading
            title="Routes"
            onOpen={selectRoute}
            create={{ label: "New route", onSelect: () => select("New route") }}
          />
          <IllustratedItem
            variant="row"
            icon={<MapPin />}
            title="Lighthouse"
            detail="Leave the ferry at dawn"
            onSelect={() => select("Lighthouse")}
          />
        </nav>
        <Text role="status">Viewing {section}</Text>
      </IllustratedColumns>
    </div>
  )
}
