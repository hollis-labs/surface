import { resolve } from "node:path"
import base from "../../web/vite.config.ts"
export default {
  ...base,
  resolve: {
    ...base.resolve,
    alias: { ...base.resolve.alias, "@surface/app": resolve(import.meta.dirname, "Journal.tsx") },
  },
}
