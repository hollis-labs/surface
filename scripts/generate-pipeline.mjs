import { execFileSync } from "node:child_process"
import { writeFileSync } from "node:fs"

// Preserve the checked-in wire types if the generator cannot be fetched or run.
const types = execFileSync("go", [
  "run", "github.com/hollis-labs/libs/agent/pipeline/cmd/pipeline-schema@v0.1.0",
  "-format", "typescript",
], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] })
writeFileSync(new URL("../packages/chat/src/pipeline.gen.ts", import.meta.url), types)
