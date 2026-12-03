// The demo's optional navigation is app composition, not a Surface default.

import { MENU_PINS } from "../../../web/src/desk/menuPins"
import { DEFAULT_NAV_GROUPS, DEFAULT_VIEW_PLACEMENT } from "../../../web/src/desk/navGroups"
import type { AppMenu } from "../../../web/src/sdk/types"

const placement = {
  ...DEFAULT_VIEW_PLACEMENT,
  // These views formerly used the page's generic fallback placement.
  chat: { groupId: "workspace", order: 90 },
  builder: { groupId: "workspace", order: 90 },
  workbench: { groupId: "workspace", order: 90 },
  browserlive: { groupId: "workspace", order: 90 },
  workflows: { groupId: "workspace", order: 90 },
  "frag.outbox": { groupId: "workspace", order: 90 },
  "surface.requests": { groupId: "workspace", order: 90 },
  "surface.start": { groupId: "workspace", order: 5 },
  work: { groupId: "workspace", order: 10 },
  align: { groupId: "workspace", order: 15 },
  trackers: { groupId: "workspace", order: 18 },
  "work.content": { groupId: "workspace", order: 20 },
  "work.writer": { groupId: "workspace", order: 30 },
  projects: { groupId: "workspace.delivery", order: 10 },
  inbox: { groupId: "workspace.delivery", order: 20 },
  notes: { groupId: "knowledge", order: 10 },
  drafts: { groupId: "knowledge", order: 20 },
  scratch: { groupId: "knowledge", order: 30 },
  frag: { groupId: "knowledge", order: 40 },
  files: { groupId: "knowledge.research", order: 10 },
  reader: { groupId: "knowledge.research", order: 20 },
  browser: { groupId: "knowledge.research", order: 30 },
  ops: { groupId: "operations", order: 10 },
  usage: { groupId: "operations", order: 15 },
  tether: { groupId: "operations", order: 20 },
  registry: { groupId: "operations", order: 30 },
  design: { groupId: "operations.design", order: 10 },
  diagram: { groupId: "operations.design", order: 20 },
  viewer: { groupId: "operations.design", order: 30 },
  terminal: { groupId: "system", order: 10 },
  assist: { groupId: "system", order: 20 },
  "surface.workflows": { groupId: "previews", order: 20 },
}
export const demoMenu: AppMenu = {
  groups: DEFAULT_NAV_GROUPS.map(({ id, title, parentId, order }) => ({ id, title, parent: parentId, order })),
  // Cards is deliberately not a menu view; its old default placement did not expose it.
  items: Object.entries(placement)
    .filter(([view]) => view !== "surface.cards")
    .map(([view, { groupId, order }]) => ({ view, group: groupId, order })),
  pins: [
    ...MENU_PINS,
    { view: "align", icon: "git-compare-arrows", label: "Visual Alignment & Drop Pad" },
    { view: "trackers", icon: "list-checks", label: "Native Trackers" },
    { view: "usage", icon: "gauge", label: "Usage Monitor" },
    { view: "surface.workflows", args: { tab: "samples" }, icon: "sparkles", label: "Workflow samples" },
  ],
}
