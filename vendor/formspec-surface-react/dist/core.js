/**
 * @filedesc `@formspec-org/surface-react/core` — core production Surface runtime.
 *
 * Tree-shakeable entrypoint for production hosts that supply their own filing
 * adapters and widget modules, excluding the preview host, in-browser filing
 * store, and starter widget bundle.
 */
export { SurfaceApp, SurfaceNav, useSurfaceApp, } from './SurfaceApp.js';
export { useBrowserLocation } from './browser-location.js';
export { SURFACE_APPEARANCE_SCRIPT } from './browser-appearance.js';
export { SurfaceRouteView } from './SurfaceRoute.js';
export { createSurfaceSemanticOutputScopeResolver, surfaceSemanticOutputSubjectRef, useSurfaceSemanticOutputs, } from './semantic-output.js';
export { SurfaceSlot, SurfaceSlotFrame, completedWidgetAction, createSurfaceSemanticControlScopeResolver, renderDefaultDefinitionForm, rendersOwnHeading, } from './SurfaceSlot.js';
export { SurfaceTransitions } from './SurfaceTransitions.js';
export { DraftDefinitionForm } from './DraftDefinitionForm.js';
export { DraftStart } from './DraftStart.js';
export { FormStatus, useFormStatusObservations, } from './FormStatus.js';
export { Heading, nextLevel } from './heading.js';
export { MODULE_WIDGET_STATE_RENDERED_CONFIG_NODES, ModuleWidgetStateView, widgetDataMatchesEmptyWhen, } from './widget-state.js';
export { allocateWidgetActionInvocationId, admitSurfaceWidgetActionInput, createWidgetActionCoordinator, createWidgetActionDelivery, normalizeWidgetActionResult, responseActionsDocumentForAction, } from './widget-action-runtime.js';
export { executeBrowserResourceEffect, resolveBrowserResourceCommand, } from './browser-resource.js';
export { deriveSurfaceRuntimeGeneration } from './runtime-generation.js';
export { readSessionDraft } from './draft-data-source.js';
export { createDraftSession, deriveDraftSubject, } from './draft-session.js';
export { loadDraftReviewInputs, } from './draft-review.js';
export { createDraftWriter, readCommittedExplanationsAtRevision, usesDraftCheckpoint, } from './draft-writer.js';
export { readSubmitEvaluation, summarizeDraftProgress, } from './draft-progress.js';
export { fenceDraftWidgetActions } from './draft-widget-action.js';
export { requireDraftResponsePins, definitionResponseRequests, resolveDefinitionReads, responseDeliveries, } from './definition-response-reads.js';
export { MobileStickyContextBar } from './mobile-shell/mobile-sticky-context-bar.js';
export { MobileBottomDock } from './mobile-shell/mobile-bottom-dock.js';
export { MobileSurfaceShell } from './mobile-shell/mobile-surface-shell.js';
export { MobileBottomSheet } from './mobile-shell/mobile-bottom-sheet.js';
export { useSheetSelection } from './mobile-shell/sheet-selection.js';
export { SectionsSheetContent, FindingsSheetContent, } from './mobile-shell/sheet-content.js';
export { QuickJumpSheetContent, } from './mobile-shell/quick-jump-sheet-content.js';
export { ResumeStrip } from './mobile-shell/resume-strip.js';
export { DependencyBadge } from './mobile-shell/dependency-badge.js';
export { LensBar } from './mobile-shell/lens-bar.js';
export { DiffTable } from './mobile-shell/diff-table.js';
