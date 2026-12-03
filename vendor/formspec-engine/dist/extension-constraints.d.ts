/** @filedesc Host extension constraint evaluators (Core §8.1) registered on an engine and handed to WASM. */
import type { ExtensionConstraintHost } from './wasm-bridge-runtime.js';
export type ExtensionConstraintEvaluationResult = boolean | {
    valid: boolean;
    message?: string;
};
export type ExtensionConstraintEvaluatorFn = (value: unknown, config: unknown, itemPath: string) => ExtensionConstraintEvaluationResult;
export interface ExtensionConstraintRegistration {
    evaluate: ExtensionConstraintEvaluatorFn;
}
/**
 * Host extension constraint evaluators in the shape Rust's evaluator calls (`ExtensionConstraintHost`).
 */
export declare class ExtensionConstraintEvaluators implements ExtensionConstraintHost {
    private readonly evaluators;
    /** Register or replace a host constraint evaluator for `name`. */
    register(name: string, registration: ExtensionConstraintRegistration | ExtensionConstraintEvaluatorFn): void;
    supports(extensionName: string): boolean;
    evaluate(extensionName: string, valueJson: string, configJson: string | undefined, itemPath: string): string;
}
