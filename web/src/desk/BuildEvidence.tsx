import { useEffect, useState } from "react"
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
    <details>
      <summary>Running build</summary>
      {error ? (
        <p role="status">{error}</p>
      ) : build ? (
        <dl className="grid gap-2 break-all">
          <div>
            <dt>App</dt>
            <dd>{build.app_version || unknown}</dd>
          </div>
          <div>
            <dt>Revision</dt>
            <dd>
              {build.app_revision || unknown} ·{" "}
              {build.app_modified === null ? "Unrecorded working tree" : build.app_modified ? "Modified" : "Clean"}
            </dd>
          </div>
          <div>
            <dt>Surface server / page</dt>
            <dd>
              {build.surface_go_version || unknown} / {build.surface_web_version || unknown}
            </dd>
          </div>
          <div>
            <dt>Theme SHA-256</dt>
            <dd>{build.theme_sha256 || unknown}</dd>
          </div>
        </dl>
      ) : (
        <p role="status">Loading build information…</p>
      )}
    </details>
  )
}
