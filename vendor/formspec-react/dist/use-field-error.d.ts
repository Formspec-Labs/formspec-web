import type { IFormEngine, ResolvedValidationResult } from '@formspec-org/engine/render';
/** True when a field value contains any non-blank user or prefilled input. */
export declare function isFieldValueNonEmpty(value: unknown): boolean;
/**
 * Determine whether an inline field error should render.
 * Regular bind errors wait for `touched` (or submit); Shape errors also surface
 * immediately when the field already holds a non-empty value, but stay quiet on
 * blank untouched fields so completeness rules do not flash red on initial load.
 */
export declare function shouldShowFieldError(field: {
    error: string | null;
    touched: boolean;
    value: unknown;
    errors: ReadonlyArray<{
        severity?: string;
        constraintKind?: string;
    }>;
}, submitted?: boolean): boolean;
/** Read live error-severity Shape validation results targeting an exact field or group path. */
export declare function readPathShapeErrors(engine: IFormEngine, path: string): ResolvedValidationResult[];
/** Reactive hook returning active error-severity Shape results targeting a group or repeat path. */
export declare function usePathShapeErrors(path: string | undefined): ResolvedValidationResult[];
/**
 * Granular field hook — only re-renders when the field's error state changes.
 * Returns the first error message string (including Shape errors targeting this field), or null if valid.
 */
export declare function useFieldError(path: string): string | null;
