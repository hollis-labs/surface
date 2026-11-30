/**
 * The fixed entries the desk menu shows after the app's own navigation. An entry is shown
 * only when the app serves its view: an app that mounts a subset of the modules must not
 * offer a window that cannot open.
 */
export interface MenuPin {
  view: string
  args?: Record<string, unknown>
  icon: string
  label: string
}

export const MENU_PINS: MenuPin[] = [
  { view: "surface.gallery", args: { section: "cards" }, icon: "swatch-book", label: "Cards & Components Preview" },
  { view: "align", icon: "git-compare-arrows", label: "Visual Alignment & Drop Pad" },
  { view: "trackers", icon: "list-checks", label: "Native Trackers" },
  { view: "usage", icon: "gauge", label: "Usage Monitor" },
  { view: "surface.workflows", args: { tab: "samples" }, icon: "sparkles", label: "Workflow Golden Samples" },
]

/** The pinned entries whose view the app serves, in order. */
export const menuPins = (served: (view: string) => boolean): MenuPin[] => MENU_PINS.filter((p) => served(p.view))
