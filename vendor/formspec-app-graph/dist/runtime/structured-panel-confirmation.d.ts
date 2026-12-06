/** @filedesc Shared StructuredPanel action confirmation admission rule for renderers and lint. */
/** A confirmation a StructuredPanel renderer can show: every label plus its own Need trace. */
export interface AdmittedStructuredPanelConfirmation {
    heading: string;
    body: string;
    confirmLabel: string;
    cancelLabel: string;
    anchors: string[];
}
export type StructuredPanelConfirmationAdmission = {
    status: 'absent';
} | {
    status: 'admitted';
    confirmation: AdmittedStructuredPanelConfirmation;
} | {
    status: 'inadmissible';
    missing: string[];
};
/**
 * The single admission rule for a StructuredPanel action `confirmation`, shared
 * by the renderer and this lint so neither can drift. An inadmissible
 * confirmation withholds its action; it never degrades to one click.
 */
export declare function structuredPanelConfirmationAdmission(action: unknown): StructuredPanelConfirmationAdmission;
