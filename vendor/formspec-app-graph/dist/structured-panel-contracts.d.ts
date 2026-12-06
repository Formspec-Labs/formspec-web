/** @filedesc Cross-artifact semantic lint for the generic StructuredPanel widget. */
import type { AppGraphContext, AppGraphDiagnostic } from './types.js';
import { structuredPanelConfirmationAdmission, type AdmittedStructuredPanelConfirmation, type StructuredPanelConfirmationAdmission } from './runtime/structured-panel-confirmation.js';
export declare const STRUCTURED_PANEL_CONTRACT_CODES: {
    readonly duplicateBlockId: "STRUCTURED-PANEL-BLOCK-ID-DUPLICATE";
    readonly duplicateKeyValueItemId: "STRUCTURED-PANEL-KEY-VALUE-ITEM-ID-DUPLICATE";
    readonly duplicateTableColumnId: "STRUCTURED-PANEL-TABLE-COLUMN-ID-DUPLICATE";
    readonly duplicateActionOutput: "STRUCTURED-PANEL-ACTION-OUTPUT-DUPLICATE";
    readonly actionUnbound: "STRUCTURED-PANEL-ACTION-UNBOUND";
    readonly actionLabelNonLiteral: "STRUCTURED-PANEL-ACTION-LABEL-NON-LITERAL";
    readonly actionConfirmationInvalid: "STRUCTURED-PANEL-ACTION-CONFIRMATION-INVALID";
    readonly dataPathImpossible: "STRUCTURED-PANEL-DATA-PATH-IMPOSSIBLE";
    readonly blockTitleSlug: "STRUCTURED-PANEL-BLOCK-TITLE-SLUG";
};
export { structuredPanelConfirmationAdmission, type AdmittedStructuredPanelConfirmation, type StructuredPanelConfirmationAdmission, };
/**
 * Validate authored StructuredPanel configuration against the exact Surface
 * bindings and loaded Data Source and Response Actions documents.
 *
 * Runtime payload absence remains a runtime diagnostic. This pass reports only
 * authored collisions and render failures proven by the loaded graph.
 */
export declare function validateStructuredPanelContracts(context: AppGraphContext): AppGraphDiagnostic[];
