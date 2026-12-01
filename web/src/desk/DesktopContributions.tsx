import { type ComponentType, useCallback, useLayoutEffect, useMemo } from "react"
import type { CanvasInsets, DesktopContributionProps } from "../sdk/types"
import { mountDesktopContribution } from "./desktop-availability"
import { moduleApi } from "./moduleApi"
import { desk } from "./store"

/** Binding and cleanup belong to the shell; each module owns its contribution's behavior. */
export function DesktopContribution({
  id,
  component: Component,
  toolbar,
  canvas,
  narrow,
  reserve,
}: {
  id: string
  component: ComponentType<DesktopContributionProps>
  toolbar: HTMLElement
  canvas: HTMLElement
  narrow: boolean
  reserve(id: string, insets: CanvasInsets | null): void
}) {
  // A module ID may stay mounted while its contribution component is replaced.
  // Each component incarnation gets its own callback scope, never reactivated by
  // a later instance of the same type. Stage child layout-effect writes until commit.
  const scope = useMemo(
    () => ({ id, component: Component, reserve, active: false, latestInsets: {} as CanvasInsets }),
    [id, Component, reserve],
  )
  const reserveInsets = useCallback(
    (insets: CanvasInsets) => {
      scope.latestInsets = insets
      if (scope.active) scope.reserve(scope.id, insets)
    },
    [scope],
  )
  useLayoutEffect(() => {
    scope.active = true
    // Child layout effects can precede this effect, including during StrictMode replay.
    scope.reserve(scope.id, scope.latestInsets)
    const unmount = mountDesktopContribution(scope.id)
    return () => {
      scope.active = false
      scope.reserve(scope.id, null)
      unmount()
    }
  }, [scope])
  return (
    <scope.component
      api={moduleApi(id)}
      desk={desk}
      narrow={narrow}
      toolbar={toolbar}
      canvas={canvas}
      reserveInsets={reserveInsets}
    />
  )
}
