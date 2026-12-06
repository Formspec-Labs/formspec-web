import type { LayoutNode } from '@formspec-org/layout';
/**
 * Sanitized inline markdown-to-HTML renderer preventing XSS, script injection,
 * srcdoc, attribute injection, and unescaped HTML vectors by rendering only an
 * explicit allowlist of inline markdown tokens (`strong`, `em`, `code`, `br`, `a`/`span`)
 * and escaping all raw HTML at the token boundary.
 */
export declare function renderSanitizedMarkdown(text: string): string;
/** Backward-compatible alias for renderSanitizedMarkdown. */
export declare const simpleMarkdown: typeof renderSanitizedMarkdown;
/** Renders a display node — checks for user override before built-in rendering. */
export declare function DisplayNode({ node }: {
    node: LayoutNode;
}): import("react/jsx-runtime").JSX.Element | null;
