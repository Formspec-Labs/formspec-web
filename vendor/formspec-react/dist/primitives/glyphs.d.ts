declare const PATHS: {
    readonly copy: "M5.5 5.5h8v8h-8zM10.5 5.5v-3h-8v8h3";
    readonly check: "M3 8.5l3.5 3.5L13 4.5";
    readonly close: "M3 3l10 10M13 3L3 13";
};
export type LedgerGlyphName = keyof typeof PATHS;
/** Hidden from assistive tech: the adjacent text carries the meaning. */
export declare function LedgerGlyph({ name }: {
    name: LedgerGlyphName;
}): import("react/jsx-runtime").JSX.Element;
export {};
