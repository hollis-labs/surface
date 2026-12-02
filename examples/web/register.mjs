// Node's TS tests use the same explicit Go-selected collection as the web build.
import { registerHooks } from "node:module"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { collectionDirectory } from "./sources.mjs"

const modules = join(collectionDirectory(), "modules")
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith("@collection/")) {
      return next(pathToFileURL(join(modules, specifier.slice("@collection/".length))).href, context)
    }
    return next(specifier, context)
  },
})
