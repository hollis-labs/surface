import type { Plugin } from "vite"
/** The Vite settings an app needs to build with @hollis-labs/surface-page. */
export declare function surfacePage(options?: {
  /** Installed theme path, relative to the Vite root; defaults to @/components/surface.css. */
  theme?: string
}): Plugin
