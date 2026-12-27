// Reference detection and resolution, framework-free and with no dependencies: the kind
// registry, the scanner that splits text into plain and reference segments, the batching
// resolver cache, the `tach:` link parser, and the kinds. Lifted from Tachyon's console
// (plugins/console/ui/src/refs, MIT, same owner) by way of Basalisk (frontend/src/cite/core),
// with the kinds Surface's modules resolve. Keep the syntax in step with the Tether skill
// `cite-references`, which teaches it to agents.
import { type ArtifactSettings, createArtifactKinds } from "./kinds/artifact.ts"
import { createForgeKinds, type RepoShortcuts } from "./kinds/forge.ts"
import { createPathKinds } from "./kinds/path.ts"
import { createUrlKind } from "./kinds/url.ts"
import type { Machines } from "./machines.ts"
import { createRefRegistry, type RefRegistry } from "./registry.ts"

export { codeRanges, detect, detectRefs, inlineCodeSpans, refKey, uniqueRefs } from "./detect.ts"
export { familyOf, REF_FAMILIES, type RefFamily } from "./family.ts"
export {
  ARTIFACT_KIND,
  ARTIFACT_PREVIEW_KIND,
  type ArtifactSettings,
  artifactLabel,
  createArtifactKinds,
} from "./kinds/artifact.ts"
export {
  createForgeKinds,
  FORGE_COMMIT_KIND,
  FORGE_PR_KIND,
  forgeUrlFor,
  parseRepoShortcuts,
  type RepoShortcuts,
} from "./kinds/forge.ts"
export { lineAnchor, PATH_KIND, parseFileRef, RELATIVE_PATH_KIND, splitAnchor } from "./kinds/path.ts"
export { createSessionKind, TETHER_SESSION_KIND } from "./kinds/session.ts"
export {
  createTesseractKinds,
  parseTesseractKey,
  TESSERACT_ITEM_KIND,
  TESSERACT_KEY_KIND,
  tesseractKeyCanonical,
} from "./kinds/tesseract.ts"
export { type Machines, parseMachines } from "./machines.ts"
export { buildPreviewCard, unavailableTitle } from "./preview.ts"
export { createRefRegistry, type RefRegistry } from "./registry.ts"
export { createRefResolverClient, type RefResolverClient, type ResolverClientOptions } from "./resolver.ts"
export { parseTachHref } from "./tach.ts"
export type * from "./types.ts"

/** What the default kinds read from the app (settings that change live). */
export interface DefaultKindOptions {
  /** `owner/name` entries whose bare `name#N` is read as a pull request. */
  repoShortcuts?: RepoShortcuts
  /** The machines files are cited on (the Cite config file's machines, surface.this_machine). */
  machines?: () => Machines
  /** The artifacts service (the Cite config file's artifacts_url and preview_domain). */
  artifacts?: () => ArtifactSettings
}

/** The page-owned protocol kinds. Optional modules contribute their own scanners. */
export function createDefaultRefRegistry(opts: DefaultKindOptions = {}): RefRegistry {
  const r = createRefRegistry()
  for (const k of [
    ...createForgeKinds({ repoShortcuts: opts.repoShortcuts }),
    ...createArtifactKinds(opts.artifacts),
    createUrlKind(),
    ...createPathKinds({ machines: opts.machines }),
  ]) {
    r.register(k)
  }
  return r
}
