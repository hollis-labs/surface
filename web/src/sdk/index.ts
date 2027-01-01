/**
 * @hollis-labs/surface-page/sdk: everything a module's web code may import from Surface.
 */

export { classifyPriorResponse } from "@hollis-labs/surface-cards"

export { describeToolCall } from "../agent/ActivityTimeline"
export { baseToolName, ItemView as ChatItemView } from "../agent/items"
export { handleComposerSmallPieceShortcut, useCurrentSmallPiece } from "../agent/SmallPieces"
export {
  createEntityCardRenderer,
  type EntityCardBodyProps,
  EntityCardRenderer,
  type ModuleEntitySnapshot,
} from "../cards/EntityCard"
export { claimCards, type ServerCard } from "../cards/store"
export { type CiteAction, type CiteActionContext, citeActions, registerCiteAction } from "../cite/actions.ts"
export {
  type ComposerChips,
  type ComposerRef,
  composerRefs,
  keepPlainReferences,
  plainReferencesFor,
  useComposerChips,
  usePlainReferences,
} from "../cite/composer.ts"
export { type CiteContent, contentTypeOf, isMedia, languageOf } from "../cite/content.ts"
export type { DefaultKindOptions, RefEntity, RefHit, RefIdentity, RefKind } from "../cite/core/index.ts"
export { createSessionKind } from "../cite/core/kinds/session.ts"
export { createTesseractKinds } from "../cite/core/kinds/tesseract.ts"
export { createPrefixKind } from "../cite/core/prefix.ts"
export { isWordChar, matches, trimTrailing } from "../cite/core/scan-utils.ts"
export {
  type CodeHighlighter,
  type CodeToken,
  type CodeTokenLines,
  type CodeTokenRole,
  type HighlightRequest,
  setCodeHighlighter,
} from "../cite/highlight.ts"
export { type LinkPreview, type LinkPreviewer, setLinkPreviewer } from "../cite/link-preview.ts"
export { CiteMessageMedia } from "../cite/media.tsx"
export { RecordBody } from "../cite/record.tsx"
export { detectCiteRefs } from "../cite/references"
export { openCite } from "../cite/store"
export {
  type CiteDetailSection,
  type CiteRowItem,
  type CiteSlotData,
  type CiteTemplate,
  type CiteVisual,
  getCiteTemplate,
  registerCiteTemplate,
  resolveCiteSlots,
} from "../cite/templates.tsx"
export { citeTerminalLinks } from "../cite/terminal.tsx"
export { iconFor as citeIcon } from "../cite/ui"
export { CiteRef, CiteText, citeMarkdownExtensions, referenceText, remarkCite } from "../cite/ui.tsx"
export { useDesktopContribution } from "../desk/desktop-availability"
export { EvidencePanel } from "../desk/EvidencePanel"
export { type ItemLink, itemPath, itemTarget, parseItemPath } from "../desk/links"
export { moduleApi } from "../desk/moduleApi"
export {
  type NavGroupDef,
  type NavItemDef,
  type NavTreeNode,
  registerNavGroup,
  registerNavItem,
  useNavTree,
} from "../desk/navGroups"
export {
  ObjectActionsMenu,
  type ObjectActionsMenuProps,
  ObjectContextArea,
  showObjectActionToast,
} from "../desk/ObjectActionsMenu"
export { followOpenTarget, openItem } from "../desk/openLink"
export {
  SystemInstancePane,
  type SystemInstancePaneProps,
  type SystemInstanceTarget,
} from "../desk/SystemInstance"
export { useFocusedWindow } from "../desk/store"
export {
  WindowBreadcrumbs,
  type WindowCrumb,
  WindowDrawer,
  WindowModal,
  WindowPaneHeader,
  WindowStage,
  type WindowStageProps,
} from "../desk/WindowPane"
export { useAnchor } from "./anchors"
export { BlockColumns, type BlockNode, type BlockRegistry, BlockTree } from "./blocks"
export { bindColumns, compositionCatalog, type SavedColumns, savedColumns } from "./composition"
export { DashboardLayout, MetricTile, type TileTone } from "./dashboard"
export {
  clock as formatObservedAt,
  type Detail as EvidenceDetail,
  type EvidenceHost,
  type EvidenceRef,
  explainGap,
  type Observation as EvidenceObservation,
  type Reading as EvidenceReading,
  type Receipt as EvidenceReceipt,
} from "./evidence"
export {
  type EvidenceEntryInfo,
  type EvidenceSession,
  useEvidence,
  useStageAction as useEvidenceStageAction,
} from "./evidenceSession"
export { useEvent, useMarks, usePlaces, useSetting } from "./hooks"
export { Icon } from "./icon"
export { addMark, replyMark, resolveMark } from "./marks"
export {
  type NearbyChoice,
  NearbyChooser,
  type NearbyChooserProps,
  type NearbyOutcome,
  type NearbyTarget,
  type NearbyVia,
} from "./nearby"
export { nearbyFromAction } from "./nearby-action"
export {
  attachAgentContext,
  formatObjectRef,
  getObjectActions,
  isObjectBookmarked,
  isObjectPinned,
  listBookmarkedObjects,
  listPinnedObjects,
  type ObjectActionContext,
  type ObjectActionDef,
  type ObjectActionGroup,
  type ObjectActionOutcome,
  type ObjectActionResult,
  type ObjectRef,
  registerObjectAction,
  registerSendTargets,
  type SendTarget,
  type SendTargetProvider,
  sendTargetsFor,
  sendWithConfirmation,
  toggleObjectBookmark,
  toggleObjectPin,
  useObjectActions,
} from "./objectActions"
export { addPlace, listPlaces, removePlace } from "./places"
export {
  RadialActions,
  type RadialActionsProps,
  type RadialCount,
  type RadialPlaceName,
  type RadialReceipt,
} from "./radial"
export { createKeyedRead, type ReadState } from "./read"
export { ReferenceBlock, ReferenceInspector } from "./reference-block"
export type {
  RequestAction,
  RequestCategory,
  RequestItem,
  RequestRenderProps,
  RequestSourceContext,
  RequestSourceDefinition,
  RequestSourceSession,
} from "./requests"
export { requestAge } from "./requests"
export { ApiError, setSetting } from "./runtime"
export type { SaveTarget } from "./save-targets"
export {
  collectionReference,
  createSelectionSession,
  type SelectionInput,
  type SelectionOptions,
  type SelectionRule,
} from "./selection"
export { ShellAccount, ShellHeader } from "./shell"
export {
  readSidebarPreference,
  type SidebarPreference,
  useSidebarState,
  writeSidebarPreference,
} from "./sidebar"
export * from "./types"
export { isOwnerTyping } from "./typing"
export {
  listStartWidgets,
  registerStartWidget,
  type StartWidgetDef,
  type StartWidgetProps,
  useStartWidgets,
} from "./widgets"
