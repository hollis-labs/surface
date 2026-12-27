import { Fragment } from "react"
import { type CiteActionContext, useCiteActions } from "./actions.ts"

/** The registered actions for one reference, where a card or record draws its actions. */
export function CiteActionSlot(ctx: CiteActionContext) {
  const list = useCiteActions()
  return (
    <>
      {list.map((a) => (
        <Fragment key={a.id}>{a.render(ctx)}</Fragment>
      ))}
    </>
  )
}
