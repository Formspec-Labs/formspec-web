/** @filedesc Shared pure JSON record helpers for runtime and authoring graph modules. */
export type JsonRecord = Record<string, unknown>;
export declare function record(value: unknown): JsonRecord | undefined;
export declare function ownProp(value: JsonRecord | undefined, key: string): unknown;
export declare function stringProp(value: JsonRecord | undefined, key: string): string | undefined;
export declare function recordArray(value: unknown): JsonRecord[];
