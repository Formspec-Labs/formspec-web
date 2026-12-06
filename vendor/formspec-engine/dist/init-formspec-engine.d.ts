/** @filedesc Public `initFormspecEngine` / `initFormspecEngineTools` — runtime WASM only until tools APIs run (ADR 0050 §8). */
import { initFormspecEngine, isFormspecEngineInitialized } from './init-runtime.js';
import type { wasmLintDocument as WasmLintDocumentFn } from './wasm-bridge-tools.js';
export { initFormspecEngine, isFormspecEngineInitialized };
/**
 * Initialize the tools WASM module used by lint/registry-authoring/changelog/sourceSchema helpers.
 * Runtime-first and preview flows do not need this.
 */
export declare function initFormspecEngineTools(): Promise<void>;
/** Whether the tools WASM module has completed initialization. */
export declare function isFormspecEngineToolsInitialized(): boolean;
/** Load the native document linter for hosts performing bundle admission. */
export declare function loadProjectionLinter(): Promise<typeof WasmLintDocumentFn>;
