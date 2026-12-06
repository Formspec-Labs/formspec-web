/** @filedesc Zero-dependency hook cell connecting optional tools WASM to runtime callers without statically importing `wasm-bridge-tools`. */
let _hook = null;
/** Called by `wasm-bridge-tools` once the tools WASM module is loaded. */
export function registerWasmToolsHook(hook) {
    _hook = hook;
}
/** Whether tools WASM has been loaded and registered in this JS realm. */
export function isRegisteredWasmToolsReady() {
    return _hook?.isReady() ?? false;
}
/** Execute a mapping document through the registered tools WASM module (for `sourceSchema` validation). */
export function executeRegisteredToolsMappingDoc(doc, source, direction) {
    if (!_hook || !_hook.isReady()) {
        throw new Error('Formspec tools WASM is not loaded. Call await initFormspecEngineTools() after await initFormspecEngine().');
    }
    return _hook.executeMappingDoc(doc, source, direction);
}
