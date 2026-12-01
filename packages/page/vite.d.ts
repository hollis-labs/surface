import type { Plugin } from "vite"
/** The Vite settings an app needs to build with @hollis-labs/surface-page. */
export declare function surfacePage(options?: {
  /** Installed theme path, relative to the Vite root; defaults to @/components/surface.css. */
  theme?: string
  /**
   * Explicit sources for the scoped web specifiers in surface.yaml / generate.Module.Web.
   * Go imports remain explicit in the app's manifest. Go module versions and replacements
   * are selected by the app's go.mod. Local directories are relative to the Vite root.
   * Every entry defaults to web/index.tsx; path is relative to its source directory.
   */
  moduleSources?: Record<
    string,
    ({ goModule: string; directory?: never } | { directory: string; goModule?: never }) & {
      path?: string
    }
  >
}): Plugin
