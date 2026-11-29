import { useEffect, useState } from "react"
import { Identifier } from "@/components/ui/identifier"
import { KeyValueStrip } from "@/components/ui/key-value-strip"
import { call } from "../sdk/runtime"

interface BuildEvidenceData {
  app_version: string
  app_revision: string
  app_modified: boolean | null
  surface_go_version: string
  surface_web_version: string
  theme_sha256: string
  assets_status: string
}

/** Read evidence from the running binary, including the page embedded in it. */
export function BuildEvidence() {
  const [build, setBuild] = useState<BuildEvidenceData | null>(null)
  const [error, setError] = useState("")
  useEffect(() => {
    let active = true
    call<BuildEvidenceData>("GET", "/api/version").then(
      (value) => {
        if (active) setBuild(value)
      },
      () => {
        if (active) setError("Build information unavailable")
      },
    )
    return () => {
      active = false
    }
  }, [])
  const unknown = "Unknown"
  return (
    <details className="type-body">
      <summary className="type-chrome">Running build</summary>
      {error ? (
        <p role="status">{error}</p>
      ) : build ? (
        <KeyValueStrip
          density="compact"
          items={[
            { id: "app", label: "App", value: <Identifier>{build.app_version || unknown}</Identifier> },
            {
              id: "revision",
              label: "Revision",
              value: (
                <>
                  <Identifier>{build.app_revision || unknown}</Identifier> ·{" "}
                  {build.app_modified === null ? "Unrecorded working tree" : build.app_modified ? "Modified" : "Clean"}
                </>
              ),
            },
            {
              id: "surface",
              label: "Surface server / page",
              value: (
                <Identifier>
                  {build.surface_go_version || unknown} / {build.surface_web_version || unknown}
                </Identifier>
              ),
            },
            {
              id: "theme",
              label: "Theme SHA-256",
              value: (
                <span className="break-all">
                  <Identifier>{build.theme_sha256 || unknown}</Identifier>
                </span>
              ),
            },
          ]}
        />
      ) : (
        <p role="status">Loading build information…</p>
      )}
    </details>
  )
}
