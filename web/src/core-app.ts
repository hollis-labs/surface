import type { AppMeta, ModuleWeb } from "./sdk/types"

export const app = { name: "surface", title: "Surface core" }
export const meta: AppMeta = { home: null, menu: null, devOnly: [] }
export const modules: Record<string, ModuleWeb> = {}
