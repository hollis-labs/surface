// Preserve the optional-module half of Surface's existing model-call check.
import { join } from "node:path"
import { check } from "../../scripts/model-calls-check.mjs"
import { collectionDirectory, examples } from "../web/sources.mjs"
const problems = check(collectionDirectory(), join(examples, "model-calls.md"))
if (problems.length) throw Error(problems.join("\n"))
console.log("collection model calls: every match is on the allowlist")
