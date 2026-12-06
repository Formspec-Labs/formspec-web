import type { ChromeStringKey } from './ui-strings.js';
export interface ContextualFindingLabelOptions {
    /** Concrete instance path (for example `details.offices[1].staff[0].email`). */
    path: string;
    /** Leaf field label when the path resolves to a field; omit or pass null for group/repeat targets. */
    leafLabel?: string | null;
    /** Resolve a group or repeat label for a concrete or normalized path. */
    groupLabel(path: string): string | undefined;
    /** Renderer chrome lookup (used for `repeat.row`). */
    chrome(key: ChromeStringKey, params?: Record<string, string | number>): string;
    /** Optional non-repeat ancestor paths already shown separately (for example workspace section roots). */
    excludeAncestors?: ReadonlySet<string>;
    /** Max length per ancestor breadcrumb segment before word-boundary truncation. Default: 54. */
    maxSegmentLength?: number;
}
/**
 * Collect authored static `label` strings from a definition's nested `items` tree, keyed by normalized path.
 * Used as a fallback when an engine does not have a live `getItemLabelSignal` entry for a static ancestor.
 */
export declare function collectStaticItemLabels(items: readonly Record<string, unknown>[] | undefined, prefix?: string, out?: Map<string, string>): Map<string, string>;
/**
 * Format a validation finding's label with its full nested parent group and repeat-row breadcrumb.
 *
 * Examples:
 * - `rows[1].rowName` -> `Row 2 — Row name`
 * - `details.offices[1].staff[0].email` -> `Details › Offices 2 › Staff 1 — Work email`
 * - `secMonitoring.visits.yearOne` (with `secMonitoring` excluded) -> `8.1a. Planned Visits — Year One`
 * - `details.offices[1].staff[0]` (group/repeat target) -> `Details › Offices 2 › Staff 1`
 */
export declare function formatContextualFindingLabel({ path, leafLabel, groupLabel, chrome, excludeAncestors, maxSegmentLength, }: ContextualFindingLabelOptions): string | null;
