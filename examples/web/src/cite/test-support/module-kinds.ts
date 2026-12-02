import { citeKinds as align } from "@collection/align/web/refs.ts"
import { citeKinds as frag } from "@collection/frag/web/refs.ts"
import { citeKinds as ops } from "@collection/ops/web/refs.ts"
import { citeKinds as registry } from "@collection/registry/web/refs.ts"
import { citeKinds as tether } from "@collection/tether/web/refs.ts"
import { citeKinds as trackers } from "@collection/trackers/web/refs.ts"
import { citeKinds as usage } from "@collection/usage/web/refs.ts"
import { citeKinds as work } from "@collection/work/web/refs.ts"

export const moduleKinds = () => [
  ...tether(),
  ...frag(),
  ...work(),
  ...ops(),
  ...registry(),
  ...align(),
  ...trackers(),
  ...usage(),
]
