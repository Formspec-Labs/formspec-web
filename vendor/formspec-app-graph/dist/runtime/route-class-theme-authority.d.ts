/** @filedesc Surface route-class theme authority map shared by renderers and policy validation. */
/**
 * Whether each declared `routeClass` admits tenant Theme token overrides.
 *
 * Exhaustive over the schema-generated `RouteClass` union by construction: a new
 * or renamed `routeClass` enum member fails to compile HERE, at the decision
 * site, instead of silently defaulting to admitted. There is no `default` arm,
 * deliberately. Note what that does and does not buy — adding `attestation` and
 * `authentication` broke the build here as intended, and flipping `operation`
 * from `admits` to `refuses` did not, because a wrong-but-total map still
 * compiles. The vocabulary's members are compiler-checked; their postures are
 * checked by `tests/ui-graph-policy-route-class.test.ts` and by running the
 * vocabulary over a real route corpus.
 *
 * `surface-spec.md` §3 Route Class; `ui-graph-policy-spec.md` §5.7.
 */
export declare const ROUTE_CLASS_THEME_AUTHORITY: {
    readonly intake: "admits";
    readonly proof: "refuses";
    readonly ceremony: "refuses";
    readonly verification: "refuses";
    readonly attestation: "refuses";
    readonly authentication: "refuses";
    readonly operation: "refuses";
};
