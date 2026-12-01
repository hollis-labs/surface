import { build } from "esbuild"
import { createDefaultRefRegistry as coreRegistry, type DefaultKindOptions, type RefKind } from "../core/index.ts"

export * from "../core/index.ts"

const bundled = await build({
  entryPoints: [new URL("module-kinds.ts", import.meta.url).pathname],
  alias: { "@hollis-labs/surface-page/sdk": new URL("sdk.ts", import.meta.url).pathname },
  bundle: true,
  write: false,
  platform: "node",
  format: "esm",
})
const { moduleKinds } = (await import(`data:text/javascript,${encodeURIComponent(bundled.outputFiles[0].text)}`)) as {
  moduleKinds: () => RefKind[]
}

/** Existing scanner regressions explicitly compose the optional modules they exercise. */
export function createDefaultRefRegistry(options: DefaultKindOptions = {}) {
  const registry = coreRegistry(options)
  for (const kind of moduleKinds()) registry.register(kind)
  return registry
}
