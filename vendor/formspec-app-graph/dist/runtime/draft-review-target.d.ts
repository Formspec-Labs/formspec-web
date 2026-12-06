/** @filedesc Resolve an authored draft review to its exact local form route and slot. */
export declare function resolveDraftReviewTarget(surface: unknown, reviewRoute: unknown, binding: unknown, widgetShape: unknown): {
    readonly status: "unresolved";
    readonly reason: "invalid-binding";
    readonly definitionRef?: undefined;
    readonly formBinding?: undefined;
} | {
    readonly status: "unresolved";
    readonly reason: "form-unresolved";
    readonly definitionRef?: undefined;
    readonly formBinding?: undefined;
} | {
    readonly status: "unresolved";
    readonly reason: "subject-keys-invalid";
    readonly definitionRef?: undefined;
    readonly formBinding?: undefined;
} | {
    readonly status: "ready";
    readonly definitionRef: string;
    readonly formBinding: import("./json-record.js").JsonRecord;
    readonly reason?: undefined;
};
