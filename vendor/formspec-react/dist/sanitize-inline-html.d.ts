/**
 * @filedesc Zero-dependency allowlist HTML sanitizer for inline markdown output.
 *
 * Runs identically in browser, happy-dom, and Node/SSR environments with strict
 * O(n) tokenization, balanced tag emission, entity-aware URL scheme validation,
 * and escaped disallowed tags (`disallowedTagsMode: 'escape'`).
 */
/**
 * Sanitizes an HTML string using the strict inline-markdown allowlist:
 * - Allowed tags: `em`, `strong`, `a`, `code`, `br`, `span`, `p`
 * - Allowed attributes: `a[href, title, target, rel]`, `span[class]`, `code[class]`
 * - Allowed `href` schemes: `http`, `https`, `mailto`, `tel`, plus relative URLs
 * - Anchor tags with missing or disallowed `href` become `<span>...</span>` with no attributes
 * - Disallowed tags are HTML-escaped (with attributes stripped); comments/PIs/CDATA are stripped
 */
export declare function sanitizeInlineHtml(html: string): string;
