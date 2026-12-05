type ThemeTokens = Readonly<Record<string, string | number>>;
/** Merge a token tier and derive companions for a primary authored at that tier. */
export declare function mergeThemeTokenTiers(base?: ThemeTokens, overrides?: ThemeTokens): Record<string, string | number>;
/**
 * Resolve a `$token.xxx` reference against component and theme token maps.
 *
 * Component tokens take precedence over theme tokens. Values that are not
 * `$token.` prefixed strings pass through unchanged. Logs a warning when
 * a token reference cannot be resolved in either map.
 *
 * @param val             - The value to resolve. Only strings starting with `$token.` are looked up.
 * @param componentTokens - Token map from the component document (higher priority).
 * @param themeTokens     - Token map from the theme document (lower priority).
 * @returns The resolved token value, or the original value if it is not a token reference.
 */
export declare function resolveToken(val: any, componentTokens: Record<string, string | number> | undefined, themeTokens: Record<string, string | number> | undefined): any;
/**
 * Emit merged theme + component tokens as `--formspec-*` CSS custom properties on `target`.
 * Component tokens override theme tokens (same merge order as `emitTokenProperties` in the web component).
 */
export declare function emitMergedThemeCssVars(target: HTMLElement, options: {
    themeTokens?: Record<string, string | number> | null;
    componentTokens?: Record<string, string | number> | null;
}): void;
/**
 * Return only the missing brand companions for an opaque hex primary override.
 * The foreground is for buttons filled with the light primary in either
 * appearance. The dark primary is an ink/focus colour for all three dark backdrops.
 * Unsupported CSS colours keep the existing fallback for that comparison.
 */
export declare function deriveSafePrimaryTokens(overrides: ThemeTokens, base?: ThemeTokens): Record<string, string>;
export {};
