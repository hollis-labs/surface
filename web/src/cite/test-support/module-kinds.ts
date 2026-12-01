import { citeKinds as align } from "../../../../modules/align/web/refs.ts"
import { citeKinds as frag } from "../../../../modules/frag/web/refs.ts"
import { citeKinds as ops } from "../../../../modules/ops/web/refs.ts"
import { citeKinds as registry } from "../../../../modules/registry/web/refs.ts"
import { citeKinds as tether } from "../../../../modules/tether/web/refs.ts"
import { citeKinds as trackers } from "../../../../modules/trackers/web/refs.ts"
import { citeKinds as usage } from "../../../../modules/usage/web/refs.ts"
import { citeKinds as work } from "../../../../modules/work/web/refs.ts"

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
