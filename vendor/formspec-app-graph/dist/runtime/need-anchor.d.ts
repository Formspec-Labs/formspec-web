/** @filedesc Canonical Needs trace anchor pattern shared by runtime renderers and coverage validation. */
/**
 * `need:<id>@<revision>` (needs-spec S8); revisions start at 1 with no leading
 * zero, matching every runtime renderer. The shared anchor regex in
 * `common.schema.json` stays broad by convention; the per-prefix grammar is
 * this spec's, so it is enforced here rather than in the schema.
 */
export declare const NEED_ANCHOR: RegExp;
