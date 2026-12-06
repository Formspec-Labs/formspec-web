/** @filedesc Shared widget delivery contract mismatch comparison for runtime registry and authoring checks. */
export interface WidgetRenderedConfigNodeContract {
    pointerPattern: string;
    kind: string;
}
/** What a renderer publishes for one widget (registry.schema.json `widgetShape.deliveryContractId`). */
export interface WidgetRuntimeContract {
    deliveryContractId: string;
    registryEntryVersion: string;
    renderedConfigNodes: readonly WidgetRenderedConfigNodeContract[];
}
export type WidgetRuntimeContractMismatchReason = 'runtime-contract-missing' | 'registry-entry-version-mismatch' | 'delivery-contract-id-mismatch' | 'rendered-config-inventory-mismatch';
/** The Registry fields a delivery contract is compared against. */
export interface WidgetRuntimeContractEntry {
    version?: unknown;
    widgetShape?: unknown;
}
/**
 * Why a delivered contract does not implement a Registry widget entry; empty
 * when it does, or when the entry declares no runtime contract. The runtime
 * resolver (`@formspec-org/surface` `createWidgetRegistry`) and the authoring
 * check `validateHostWidgetContracts` both call this, so a refusal reads
 * the same at authoring and at publication.
 */
export declare function widgetContractMismatchReasons(entry: WidgetRuntimeContractEntry, contract: WidgetRuntimeContract | undefined): WidgetRuntimeContractMismatchReason[];
