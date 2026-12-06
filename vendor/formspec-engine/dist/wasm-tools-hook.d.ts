/** @filedesc Zero-dependency hook cell connecting optional tools WASM to runtime callers without statically importing `wasm-bridge-tools`. */
export interface WasmToolsHook {
    isReady(): boolean;
    executeMappingDoc(doc: unknown, source: unknown, direction: 'forward' | 'reverse'): {
        direction: string;
        output: any;
        rulesApplied: number;
        diagnostics: any[];
    };
}
/** Called by `wasm-bridge-tools` once the tools WASM module is loaded. */
export declare function registerWasmToolsHook(hook: WasmToolsHook): void;
/** Whether tools WASM has been loaded and registered in this JS realm. */
export declare function isRegisteredWasmToolsReady(): boolean;
/** Execute a mapping document through the registered tools WASM module (for `sourceSchema` validation). */
export declare function executeRegisteredToolsMappingDoc(doc: unknown, source: unknown, direction: 'forward' | 'reverse'): {
    direction: string;
    output: any;
    rulesApplied: number;
    diagnostics: any[];
};
