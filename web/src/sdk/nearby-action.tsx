import { Icon } from "./icon"
import type { NearbyChoice, NearbyChooserProps } from "./nearby"
import { actionDestinations } from "./nearby-model"
import { getObjectActions, type ObjectActionContext, type ObjectActionDef, type ObjectRef } from "./objectActions"

/** Bind a chooser to an object action registered with `registerObjectAction`:
 * its `children` are the destinations, and each child's `run` is the command.
 * At execution the action is looked up again and the child's `when` re-checked,
 * so a destination the owning app has since withdrawn is rejected. */
export function nearbyFromAction(
  actionId: string,
  obj: ObjectRef,
  ctx: ObjectActionContext,
): Pick<NearbyChooserProps<NearbyChoice>, "targets" | "onChoose"> {
  const current = (): ObjectActionDef | undefined =>
    getObjectActions(obj, { excludeBuiltins: true }).find((a) => a.id === actionId)
  const action = current()
  const icons = new Map(action?.children?.map((c) => [c.id, c.icon]))
  return {
    targets: action
      ? actionDestinations(action, obj).map((t) => ({ ...t, icon: icons.get(t.id) && <Icon name={icons.get(t.id)} /> }))
      : [],
    onChoose: async (target) => {
      const live = current()
      const child = live?.children?.find((c) => c.id === target.id)
      if (!live || !child || (child.when && !child.when(obj)))
        return { rejected: `${target.label} is no longer available.` }
      await child.run(obj, ctx)
    },
  }
}
