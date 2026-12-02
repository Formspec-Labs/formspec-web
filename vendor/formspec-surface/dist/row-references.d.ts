/** @filedesc Cross-form repeatable-group referential integrity key collection (`rowReferences`, Core §4.2.2.2). */
import type { DefinitionResponseSelectionRequest, FormDefinition, ResponseSelector } from '@formspec-org/types';
import type { DataSourceSubject } from './data-source-loader.js';
export interface RowReferenceDecl {
    groupPath: string;
    keyField: string;
    selection: DefinitionResponseSelectionRequest['selection'];
    targetPath: string;
    message?: string;
}
/** Extract all repeatable-group `rowReferences` rules from a Definition. */
export declare function extractRowReferences(definition: FormDefinition): RowReferenceDecl[];
/** Collect referenced key strings across delivered Response data values along `targetPath`. */
export declare function collectReferencedKeysFromValue(targetPath: string, value: unknown): string[];
/**
 * Resolve each `rowReferences` selection strictly inside `context.scope` (`status: 'completed'`)
 * and collect referenced row keys grouped by `(groupPath, keyField)`.
 */
export declare function collectReferencedRowKeys(definition: FormDefinition, selector: ResponseSelector | undefined, context: {
    scope: string;
    consumerSubject?: DataSourceSubject['keys'];
    failClosed?: boolean;
}, signal?: AbortSignal): Promise<Record<string, Record<string, string[]>>>;
