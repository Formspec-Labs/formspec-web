/**
 * @filedesc React-free metadata and Registry widget shapes for the four
 * standard domain-neutral multi-actor workflow widgets:
 *
 * 1. `ReviewQueue` — multi-actor review queue with status filter, inspection,
 *    approve/return/reopen actions, required rationale capture, and confirmation.
 * 2. `DesignationConfirmation` — official designation/certification confirmation
 *    with explicit preimage statement, summary facts, and unchecked attestation.
 * 3. `EntityClosureGuard` — safe child-entity close/removal guard blocking hard
 *    removal when references exist and requiring ISO `closedOn` + confirmation.
 * 4. `AuthorizedExport` — authorized record/notice export gated on explicit
 *    `exportScope.authorized === true`, format allowlist intersection, and
 *    host-pinned subject scope.
 */
import type { Generation } from '@formspec-org/types';
export interface WorkflowGeneratedNode {
    'x-generation'?: Generation;
}
export interface WorkflowActionConfirmationConfig extends WorkflowGeneratedNode {
    heading: string;
    body: string;
    confirmLabel: string;
    cancelLabel: string;
}
export interface WorkflowPayloadSelector {
    /** Dot-separated safe path relative to the item/data object; '' selects the object. */
    path: string;
}
export type WorkflowPayloadConfig = Readonly<Record<string, WorkflowPayloadSelector>>;
export interface ReviewQueueColumnConfig extends WorkflowGeneratedNode {
    id: string;
    key: string;
    label: string;
    numeric?: boolean;
}
export interface ReviewQueueStatusOptionConfig extends WorkflowGeneratedNode {
    value: string;
    label: string;
}
export interface ReviewQueueRowActionConfig extends WorkflowGeneratedNode {
    id: string;
    outputName: string;
    emphasis?: 'primary' | 'secondary' | 'danger';
    allowedStatuses?: readonly string[];
    requireComment?: boolean;
    commentField?: string;
    payload?: WorkflowPayloadConfig;
    pendingLabel?: string;
    successMessage?: string;
    failureMessage?: string;
    confirmation?: WorkflowActionConfirmationConfig;
}
export interface ReviewQueueConfig extends WorkflowGeneratedNode {
    heading?: string;
    caption?: string;
    emptyMessage?: string;
    filterLabel?: string;
    allStatusesLabel?: string;
    commentLabel?: string;
    commentPlaceholder?: string;
    rowKey?: string;
    rowHeaderKey?: string;
    statusKey?: string;
    columns: readonly ReviewQueueColumnConfig[];
    statuses?: readonly ReviewQueueStatusOptionConfig[];
    rowActions: readonly ReviewQueueRowActionConfig[];
}
export interface ReviewQueueData {
    items?: readonly Readonly<Record<string, unknown>>[];
    rows?: readonly Readonly<Record<string, unknown>>[];
}
export interface DesignationSummaryFieldConfig extends WorkflowGeneratedNode {
    id: string;
    label: string;
    path: string;
}
export interface DesignationConfirmationConfig extends WorkflowGeneratedNode {
    heading: string;
    statement: string;
    acknowledgementLabel: string;
    confirmOutputName?: string;
    declineOutputName?: string;
    summaryFields?: readonly DesignationSummaryFieldConfig[];
    requireNoteOnDecline?: boolean;
    noteLabel?: string;
    unavailableMessage?: string;
    pendingLabel?: string;
    successMessage?: string;
    failureMessage?: string;
    confirmation?: WorkflowActionConfirmationConfig;
}
export interface DesignationConfirmationRecord {
    subjectId: string;
    designeeName?: string;
    designeeRole?: string;
    authorityReference?: string;
    effectiveDate?: string;
    status?: string;
    authorityVerified?: boolean;
    [key: string]: unknown;
}
export interface DesignationConfirmationData {
    designation: DesignationConfirmationRecord;
    actor: {
        id: string;
        displayName?: string;
    };
}
export interface EntityClosureGuardConfig extends WorkflowGeneratedNode {
    heading: string;
    referencedGuardMessage: string;
    closedOnLabel: string;
    reasonLabel?: string;
    requireReason?: boolean;
    alreadyClosedMessage?: string;
    unavailableMessage?: string;
    closeConfirmation: WorkflowActionConfirmationConfig;
    removeConfirmation?: WorkflowActionConfirmationConfig;
    pendingLabel?: string;
    successMessage?: string;
    failureMessage?: string;
}
export interface EntityClosureGuardRecord {
    id: string;
    name: string;
    status?: string;
    referenceCount: number;
    referencedBy?: readonly string[];
    closedOn?: string;
}
export interface EntityClosureGuardData {
    entity: EntityClosureGuardRecord;
}
export interface AuthorizedExportFormatConfig extends WorkflowGeneratedNode {
    id: string;
    label: string;
    mediaType?: string;
}
export interface AuthorizedExportConfig extends WorkflowGeneratedNode {
    heading: string;
    description?: string;
    formatLabel: string;
    unauthorizedMessage: string;
    emptyMessage?: string;
    downloadLabel?: string;
    formats: readonly AuthorizedExportFormatConfig[];
    confirmation?: WorkflowActionConfirmationConfig;
    pendingLabel?: string;
    successMessage?: string;
    failureMessage?: string;
}
export interface AuthorizedExportScope {
    authorized: boolean;
    scopeLabel?: string;
    subjectId?: string;
    availableFormats?: readonly string[];
    recordCount?: number;
    exportedAt?: string;
    artifactUrl?: string;
    artifactDigest?: string;
}
export interface AuthorizedExportData {
    exportScope: AuthorizedExportScope;
}
export declare const REVIEW_QUEUE_DELIVERY_CONTRACT_ID = "@formspec-org/surface-react/ReviewQueue@0.1";
export declare const DESIGNATION_CONFIRMATION_DELIVERY_CONTRACT_ID = "@formspec-org/surface-react/DesignationConfirmation@0.1";
export declare const ENTITY_CLOSURE_GUARD_DELIVERY_CONTRACT_ID = "@formspec-org/surface-react/EntityClosureGuard@0.1";
export declare const AUTHORIZED_EXPORT_DELIVERY_CONTRACT_ID = "@formspec-org/surface-react/AuthorizedExport@0.1";
export declare const REVIEW_QUEUE_RENDERED_CONFIG_NODES: readonly [{
    readonly pointerPattern: "";
    readonly kind: "review-queue";
}, {
    readonly pointerPattern: "/columns/*";
    readonly kind: "review-queue-column";
}, {
    readonly pointerPattern: "/statuses/*";
    readonly kind: "review-queue-status";
}, {
    readonly pointerPattern: "/rowActions/*";
    readonly kind: "review-queue-row-action";
}, {
    readonly pointerPattern: "/rowActions/*/confirmation";
    readonly kind: "review-queue-action-confirmation";
}, {
    readonly pointerPattern: "/stateViews/*";
    readonly kind: "module-widget-state-view";
}, {
    readonly pointerPattern: "/stateViews/*/actions/*";
    readonly kind: "module-widget-state-action";
}];
export declare const DESIGNATION_CONFIRMATION_RENDERED_CONFIG_NODES: readonly [{
    readonly pointerPattern: "";
    readonly kind: "designation-confirmation";
}, {
    readonly pointerPattern: "/summaryFields/*";
    readonly kind: "designation-confirmation-field";
}, {
    readonly pointerPattern: "/confirmation";
    readonly kind: "designation-confirmation-dialog";
}, {
    readonly pointerPattern: "/stateViews/*";
    readonly kind: "module-widget-state-view";
}, {
    readonly pointerPattern: "/stateViews/*/actions/*";
    readonly kind: "module-widget-state-action";
}];
export declare const ENTITY_CLOSURE_GUARD_RENDERED_CONFIG_NODES: readonly [{
    readonly pointerPattern: "";
    readonly kind: "entity-closure-guard";
}, {
    readonly pointerPattern: "/closeConfirmation";
    readonly kind: "entity-closure-close-confirmation";
}, {
    readonly pointerPattern: "/removeConfirmation";
    readonly kind: "entity-closure-remove-confirmation";
}, {
    readonly pointerPattern: "/stateViews/*";
    readonly kind: "module-widget-state-view";
}, {
    readonly pointerPattern: "/stateViews/*/actions/*";
    readonly kind: "module-widget-state-action";
}];
export declare const AUTHORIZED_EXPORT_RENDERED_CONFIG_NODES: readonly [{
    readonly pointerPattern: "";
    readonly kind: "authorized-export";
}, {
    readonly pointerPattern: "/formats/*";
    readonly kind: "authorized-export-format";
}, {
    readonly pointerPattern: "/confirmation";
    readonly kind: "authorized-export-confirmation";
}, {
    readonly pointerPattern: "/stateViews/*";
    readonly kind: "module-widget-state-view";
}, {
    readonly pointerPattern: "/stateViews/*/actions/*";
    readonly kind: "module-widget-state-action";
}];
export declare const REVIEW_QUEUE_CONFIG_SCHEMA: {
    readonly type: "object";
    readonly additionalProperties: false;
    readonly required: readonly ["columns", "rowActions"];
    readonly properties: {
        readonly 'x-generation': {
            readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
        };
        readonly emptyWhen: {
            readonly type: "object";
            readonly additionalProperties: false;
            readonly required: readonly ["inputName"];
            readonly properties: {
                readonly inputName: {
                    readonly type: "string";
                    readonly minLength: 1;
                };
                readonly path: {
                    readonly anyOf: readonly [{
                        readonly const: "";
                    }, {
                        readonly type: "string";
                        readonly pattern: "^(?!.*(?:^|\\.)(?:__proto__|prototype|constructor)(?:\\.|$))[a-zA-Z0-9_-]+(\\.[a-zA-Z0-9_-]+)*$";
                    }];
                };
            };
        };
        readonly stateViews: {
            readonly type: "object";
            readonly additionalProperties: false;
            readonly properties: {
                readonly loading: {
                    readonly type: "object";
                    readonly additionalProperties: false;
                    readonly properties: {
                        readonly actions: {
                            readonly type: "array";
                            readonly items: {
                                readonly oneOf: readonly [{
                                    readonly type: "object";
                                    readonly additionalProperties: false;
                                    readonly required: readonly ["kind", "label"];
                                    readonly properties: {
                                        readonly 'x-generation': {
                                            readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                        };
                                        readonly kind: {
                                            readonly const: "retry";
                                        };
                                        readonly label: {
                                            readonly type: "string";
                                            readonly minLength: 1;
                                        };
                                        readonly emphasis: {
                                            readonly enum: readonly ["primary", "secondary", "danger"];
                                        };
                                    };
                                }, {
                                    readonly type: "object";
                                    readonly additionalProperties: false;
                                    readonly required: readonly ["kind", "outputName"];
                                    readonly properties: {
                                        readonly 'x-generation': {
                                            readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                        };
                                        readonly kind: {
                                            readonly const: "output";
                                        };
                                        readonly outputName: {
                                            readonly type: "string";
                                            readonly minLength: 1;
                                        };
                                        readonly emphasis: {
                                            readonly enum: readonly ["primary", "secondary", "danger"];
                                        };
                                    };
                                }];
                            };
                        };
                        readonly 'x-generation': {
                            readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                        };
                        readonly heading: {
                            readonly type: "string";
                            readonly minLength: 1;
                        };
                        readonly body: {
                            readonly type: "string";
                            readonly minLength: 1;
                        };
                    };
                };
                readonly empty: {
                    readonly type: "object";
                    readonly additionalProperties: false;
                    readonly properties: {
                        readonly actions: {
                            readonly type: "array";
                            readonly items: {
                                readonly oneOf: readonly [{
                                    readonly type: "object";
                                    readonly additionalProperties: false;
                                    readonly required: readonly ["kind", "label"];
                                    readonly properties: {
                                        readonly 'x-generation': {
                                            readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                        };
                                        readonly kind: {
                                            readonly const: "retry";
                                        };
                                        readonly label: {
                                            readonly type: "string";
                                            readonly minLength: 1;
                                        };
                                        readonly emphasis: {
                                            readonly enum: readonly ["primary", "secondary", "danger"];
                                        };
                                    };
                                }, {
                                    readonly type: "object";
                                    readonly additionalProperties: false;
                                    readonly required: readonly ["kind", "outputName"];
                                    readonly properties: {
                                        readonly 'x-generation': {
                                            readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                        };
                                        readonly kind: {
                                            readonly const: "output";
                                        };
                                        readonly outputName: {
                                            readonly type: "string";
                                            readonly minLength: 1;
                                        };
                                        readonly emphasis: {
                                            readonly enum: readonly ["primary", "secondary", "danger"];
                                        };
                                    };
                                }];
                            };
                        };
                        readonly 'x-generation': {
                            readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                        };
                        readonly heading: {
                            readonly type: "string";
                            readonly minLength: 1;
                        };
                        readonly body: {
                            readonly type: "string";
                            readonly minLength: 1;
                        };
                    };
                };
                readonly unavailable: {
                    readonly type: "object";
                    readonly additionalProperties: false;
                    readonly properties: {
                        readonly actions: {
                            readonly type: "array";
                            readonly items: {
                                readonly oneOf: readonly [{
                                    readonly type: "object";
                                    readonly additionalProperties: false;
                                    readonly required: readonly ["kind", "label"];
                                    readonly properties: {
                                        readonly 'x-generation': {
                                            readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                        };
                                        readonly kind: {
                                            readonly const: "retry";
                                        };
                                        readonly label: {
                                            readonly type: "string";
                                            readonly minLength: 1;
                                        };
                                        readonly emphasis: {
                                            readonly enum: readonly ["primary", "secondary", "danger"];
                                        };
                                    };
                                }, {
                                    readonly type: "object";
                                    readonly additionalProperties: false;
                                    readonly required: readonly ["kind", "outputName"];
                                    readonly properties: {
                                        readonly 'x-generation': {
                                            readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                        };
                                        readonly kind: {
                                            readonly const: "output";
                                        };
                                        readonly outputName: {
                                            readonly type: "string";
                                            readonly minLength: 1;
                                        };
                                        readonly emphasis: {
                                            readonly enum: readonly ["primary", "secondary", "danger"];
                                        };
                                    };
                                }];
                            };
                        };
                        readonly 'x-generation': {
                            readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                        };
                        readonly heading: {
                            readonly type: "string";
                            readonly minLength: 1;
                        };
                        readonly body: {
                            readonly type: "string";
                            readonly minLength: 1;
                        };
                    };
                };
                readonly error: {
                    readonly type: "object";
                    readonly additionalProperties: false;
                    readonly properties: {
                        readonly actions: {
                            readonly type: "array";
                            readonly items: {
                                readonly oneOf: readonly [{
                                    readonly type: "object";
                                    readonly additionalProperties: false;
                                    readonly required: readonly ["kind", "label"];
                                    readonly properties: {
                                        readonly 'x-generation': {
                                            readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                        };
                                        readonly kind: {
                                            readonly const: "retry";
                                        };
                                        readonly label: {
                                            readonly type: "string";
                                            readonly minLength: 1;
                                        };
                                        readonly emphasis: {
                                            readonly enum: readonly ["primary", "secondary", "danger"];
                                        };
                                    };
                                }, {
                                    readonly type: "object";
                                    readonly additionalProperties: false;
                                    readonly required: readonly ["kind", "outputName"];
                                    readonly properties: {
                                        readonly 'x-generation': {
                                            readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                        };
                                        readonly kind: {
                                            readonly const: "output";
                                        };
                                        readonly outputName: {
                                            readonly type: "string";
                                            readonly minLength: 1;
                                        };
                                        readonly emphasis: {
                                            readonly enum: readonly ["primary", "secondary", "danger"];
                                        };
                                    };
                                }];
                            };
                        };
                        readonly 'x-generation': {
                            readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                        };
                        readonly heading: {
                            readonly type: "string";
                            readonly minLength: 1;
                        };
                        readonly body: {
                            readonly type: "string";
                            readonly minLength: 1;
                        };
                    };
                };
            };
        };
        readonly heading: {
            readonly type: "string";
            readonly minLength: 1;
        };
        readonly caption: {
            readonly type: "string";
            readonly minLength: 1;
        };
        readonly emptyMessage: {
            readonly type: "string";
            readonly minLength: 1;
        };
        readonly filterLabel: {
            readonly type: "string";
            readonly minLength: 1;
        };
        readonly allStatusesLabel: {
            readonly type: "string";
            readonly minLength: 1;
        };
        readonly commentLabel: {
            readonly type: "string";
            readonly minLength: 1;
        };
        readonly commentPlaceholder: {
            readonly type: "string";
            readonly minLength: 1;
        };
        readonly rowKey: {
            readonly type: "string";
            readonly pattern: "^(?!.*(?:^|\\.)(?:__proto__|prototype|constructor)(?:\\.|$))[a-zA-Z0-9_-]+(\\.[a-zA-Z0-9_-]+)*$";
        };
        readonly rowHeaderKey: {
            readonly type: "string";
            readonly pattern: "^(?!.*(?:^|\\.)(?:__proto__|prototype|constructor)(?:\\.|$))[a-zA-Z0-9_-]+(\\.[a-zA-Z0-9_-]+)*$";
        };
        readonly statusKey: {
            readonly type: "string";
            readonly pattern: "^(?!.*(?:^|\\.)(?:__proto__|prototype|constructor)(?:\\.|$))[a-zA-Z0-9_-]+(\\.[a-zA-Z0-9_-]+)*$";
        };
        readonly columns: {
            readonly type: "array";
            readonly minItems: 1;
            readonly items: {
                readonly type: "object";
                readonly additionalProperties: false;
                readonly required: readonly ["id", "key", "label"];
                readonly properties: {
                    readonly 'x-generation': {
                        readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                    };
                    readonly id: {
                        readonly type: "string";
                        readonly pattern: "^[a-zA-Z][a-zA-Z0-9_-]*$";
                    };
                    readonly key: {
                        readonly type: "string";
                        readonly pattern: "^(?!.*(?:^|\\.)(?:__proto__|prototype|constructor)(?:\\.|$))[a-zA-Z0-9_-]+(\\.[a-zA-Z0-9_-]+)*$";
                    };
                    readonly label: {
                        readonly type: "string";
                        readonly minLength: 1;
                    };
                    readonly numeric: {
                        readonly type: "boolean";
                    };
                };
            };
        };
        readonly statuses: {
            readonly type: "array";
            readonly items: {
                readonly type: "object";
                readonly additionalProperties: false;
                readonly required: readonly ["value", "label"];
                readonly properties: {
                    readonly 'x-generation': {
                        readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                    };
                    readonly value: {
                        readonly type: "string";
                        readonly minLength: 1;
                    };
                    readonly label: {
                        readonly type: "string";
                        readonly minLength: 1;
                    };
                };
            };
        };
        readonly rowActions: {
            readonly type: "array";
            readonly minItems: 1;
            readonly items: {
                readonly type: "object";
                readonly additionalProperties: false;
                readonly required: readonly ["id", "outputName"];
                readonly properties: {
                    readonly 'x-generation': {
                        readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                    };
                    readonly id: {
                        readonly type: "string";
                        readonly pattern: "^[a-zA-Z][a-zA-Z0-9_-]*$";
                    };
                    readonly outputName: {
                        readonly type: "string";
                        readonly minLength: 1;
                    };
                    readonly emphasis: {
                        readonly enum: readonly ["primary", "secondary", "danger"];
                    };
                    readonly allowedStatuses: {
                        readonly type: "array";
                        readonly minItems: 1;
                        readonly items: {
                            readonly type: "string";
                            readonly minLength: 1;
                        };
                    };
                    readonly requireComment: {
                        readonly type: "boolean";
                    };
                    readonly commentField: {
                        readonly type: "string";
                        readonly pattern: "^[a-zA-Z][a-zA-Z0-9_-]*$";
                    };
                    readonly payload: {
                        readonly type: "object";
                        readonly propertyNames: {
                            readonly type: "string";
                            readonly pattern: "^[a-zA-Z][a-zA-Z0-9_-]*$";
                        };
                        readonly additionalProperties: {
                            readonly type: "object";
                            readonly additionalProperties: false;
                            readonly required: readonly ["path"];
                            readonly properties: {
                                readonly path: {
                                    readonly anyOf: readonly [{
                                        readonly const: "";
                                    }, {
                                        readonly type: "string";
                                        readonly pattern: "^(?!.*(?:^|\\.)(?:__proto__|prototype|constructor)(?:\\.|$))[a-zA-Z0-9_-]+(\\.[a-zA-Z0-9_-]+)*$";
                                    }];
                                };
                            };
                        };
                    };
                    readonly pendingLabel: {
                        readonly type: "string";
                        readonly minLength: 1;
                    };
                    readonly successMessage: {
                        readonly type: "string";
                        readonly minLength: 1;
                    };
                    readonly failureMessage: {
                        readonly type: "string";
                        readonly minLength: 1;
                    };
                    readonly confirmation: {
                        readonly type: "object";
                        readonly additionalProperties: false;
                        readonly required: readonly ["heading", "body", "confirmLabel", "cancelLabel"];
                        readonly properties: {
                            readonly 'x-generation': {
                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                            };
                            readonly heading: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                            readonly body: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                            readonly confirmLabel: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                            readonly cancelLabel: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                        };
                    };
                };
            };
        };
    };
};
export declare const DESIGNATION_CONFIRMATION_CONFIG_SCHEMA: {
    readonly type: "object";
    readonly additionalProperties: false;
    readonly required: readonly ["heading", "statement", "acknowledgementLabel"];
    readonly properties: {
        readonly 'x-generation': {
            readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
        };
        readonly emptyWhen: {
            readonly type: "object";
            readonly additionalProperties: false;
            readonly required: readonly ["inputName"];
            readonly properties: {
                readonly inputName: {
                    readonly type: "string";
                    readonly minLength: 1;
                };
                readonly path: {
                    readonly anyOf: readonly [{
                        readonly const: "";
                    }, {
                        readonly type: "string";
                        readonly pattern: "^(?!.*(?:^|\\.)(?:__proto__|prototype|constructor)(?:\\.|$))[a-zA-Z0-9_-]+(\\.[a-zA-Z0-9_-]+)*$";
                    }];
                };
            };
        };
        readonly stateViews: {
            readonly type: "object";
            readonly additionalProperties: false;
            readonly properties: {
                readonly loading: {
                    readonly type: "object";
                    readonly additionalProperties: false;
                    readonly properties: {
                        readonly actions: {
                            readonly type: "array";
                            readonly items: {
                                readonly oneOf: readonly [{
                                    readonly type: "object";
                                    readonly additionalProperties: false;
                                    readonly required: readonly ["kind", "label"];
                                    readonly properties: {
                                        readonly 'x-generation': {
                                            readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                        };
                                        readonly kind: {
                                            readonly const: "retry";
                                        };
                                        readonly label: {
                                            readonly type: "string";
                                            readonly minLength: 1;
                                        };
                                        readonly emphasis: {
                                            readonly enum: readonly ["primary", "secondary", "danger"];
                                        };
                                    };
                                }, {
                                    readonly type: "object";
                                    readonly additionalProperties: false;
                                    readonly required: readonly ["kind", "outputName"];
                                    readonly properties: {
                                        readonly 'x-generation': {
                                            readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                        };
                                        readonly kind: {
                                            readonly const: "output";
                                        };
                                        readonly outputName: {
                                            readonly type: "string";
                                            readonly minLength: 1;
                                        };
                                        readonly emphasis: {
                                            readonly enum: readonly ["primary", "secondary", "danger"];
                                        };
                                    };
                                }];
                            };
                        };
                        readonly 'x-generation': {
                            readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                        };
                        readonly heading: {
                            readonly type: "string";
                            readonly minLength: 1;
                        };
                        readonly body: {
                            readonly type: "string";
                            readonly minLength: 1;
                        };
                    };
                };
                readonly empty: {
                    readonly type: "object";
                    readonly additionalProperties: false;
                    readonly properties: {
                        readonly actions: {
                            readonly type: "array";
                            readonly items: {
                                readonly oneOf: readonly [{
                                    readonly type: "object";
                                    readonly additionalProperties: false;
                                    readonly required: readonly ["kind", "label"];
                                    readonly properties: {
                                        readonly 'x-generation': {
                                            readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                        };
                                        readonly kind: {
                                            readonly const: "retry";
                                        };
                                        readonly label: {
                                            readonly type: "string";
                                            readonly minLength: 1;
                                        };
                                        readonly emphasis: {
                                            readonly enum: readonly ["primary", "secondary", "danger"];
                                        };
                                    };
                                }, {
                                    readonly type: "object";
                                    readonly additionalProperties: false;
                                    readonly required: readonly ["kind", "outputName"];
                                    readonly properties: {
                                        readonly 'x-generation': {
                                            readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                        };
                                        readonly kind: {
                                            readonly const: "output";
                                        };
                                        readonly outputName: {
                                            readonly type: "string";
                                            readonly minLength: 1;
                                        };
                                        readonly emphasis: {
                                            readonly enum: readonly ["primary", "secondary", "danger"];
                                        };
                                    };
                                }];
                            };
                        };
                        readonly 'x-generation': {
                            readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                        };
                        readonly heading: {
                            readonly type: "string";
                            readonly minLength: 1;
                        };
                        readonly body: {
                            readonly type: "string";
                            readonly minLength: 1;
                        };
                    };
                };
                readonly unavailable: {
                    readonly type: "object";
                    readonly additionalProperties: false;
                    readonly properties: {
                        readonly actions: {
                            readonly type: "array";
                            readonly items: {
                                readonly oneOf: readonly [{
                                    readonly type: "object";
                                    readonly additionalProperties: false;
                                    readonly required: readonly ["kind", "label"];
                                    readonly properties: {
                                        readonly 'x-generation': {
                                            readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                        };
                                        readonly kind: {
                                            readonly const: "retry";
                                        };
                                        readonly label: {
                                            readonly type: "string";
                                            readonly minLength: 1;
                                        };
                                        readonly emphasis: {
                                            readonly enum: readonly ["primary", "secondary", "danger"];
                                        };
                                    };
                                }, {
                                    readonly type: "object";
                                    readonly additionalProperties: false;
                                    readonly required: readonly ["kind", "outputName"];
                                    readonly properties: {
                                        readonly 'x-generation': {
                                            readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                        };
                                        readonly kind: {
                                            readonly const: "output";
                                        };
                                        readonly outputName: {
                                            readonly type: "string";
                                            readonly minLength: 1;
                                        };
                                        readonly emphasis: {
                                            readonly enum: readonly ["primary", "secondary", "danger"];
                                        };
                                    };
                                }];
                            };
                        };
                        readonly 'x-generation': {
                            readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                        };
                        readonly heading: {
                            readonly type: "string";
                            readonly minLength: 1;
                        };
                        readonly body: {
                            readonly type: "string";
                            readonly minLength: 1;
                        };
                    };
                };
                readonly error: {
                    readonly type: "object";
                    readonly additionalProperties: false;
                    readonly properties: {
                        readonly actions: {
                            readonly type: "array";
                            readonly items: {
                                readonly oneOf: readonly [{
                                    readonly type: "object";
                                    readonly additionalProperties: false;
                                    readonly required: readonly ["kind", "label"];
                                    readonly properties: {
                                        readonly 'x-generation': {
                                            readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                        };
                                        readonly kind: {
                                            readonly const: "retry";
                                        };
                                        readonly label: {
                                            readonly type: "string";
                                            readonly minLength: 1;
                                        };
                                        readonly emphasis: {
                                            readonly enum: readonly ["primary", "secondary", "danger"];
                                        };
                                    };
                                }, {
                                    readonly type: "object";
                                    readonly additionalProperties: false;
                                    readonly required: readonly ["kind", "outputName"];
                                    readonly properties: {
                                        readonly 'x-generation': {
                                            readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                        };
                                        readonly kind: {
                                            readonly const: "output";
                                        };
                                        readonly outputName: {
                                            readonly type: "string";
                                            readonly minLength: 1;
                                        };
                                        readonly emphasis: {
                                            readonly enum: readonly ["primary", "secondary", "danger"];
                                        };
                                    };
                                }];
                            };
                        };
                        readonly 'x-generation': {
                            readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                        };
                        readonly heading: {
                            readonly type: "string";
                            readonly minLength: 1;
                        };
                        readonly body: {
                            readonly type: "string";
                            readonly minLength: 1;
                        };
                    };
                };
            };
        };
        readonly heading: {
            readonly type: "string";
            readonly minLength: 1;
        };
        readonly statement: {
            readonly type: "string";
            readonly minLength: 1;
        };
        readonly acknowledgementLabel: {
            readonly type: "string";
            readonly minLength: 1;
        };
        readonly confirmOutputName: {
            readonly type: "string";
            readonly minLength: 1;
        };
        readonly declineOutputName: {
            readonly type: "string";
            readonly minLength: 1;
        };
        readonly summaryFields: {
            readonly type: "array";
            readonly items: {
                readonly type: "object";
                readonly additionalProperties: false;
                readonly required: readonly ["id", "label", "path"];
                readonly properties: {
                    readonly 'x-generation': {
                        readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                    };
                    readonly id: {
                        readonly type: "string";
                        readonly pattern: "^[a-zA-Z][a-zA-Z0-9_-]*$";
                    };
                    readonly label: {
                        readonly type: "string";
                        readonly minLength: 1;
                    };
                    readonly path: {
                        readonly type: "string";
                        readonly pattern: "^(?!.*(?:^|\\.)(?:__proto__|prototype|constructor)(?:\\.|$))[a-zA-Z0-9_-]+(\\.[a-zA-Z0-9_-]+)*$";
                    };
                };
            };
        };
        readonly requireNoteOnDecline: {
            readonly type: "boolean";
        };
        readonly noteLabel: {
            readonly type: "string";
            readonly minLength: 1;
        };
        readonly unavailableMessage: {
            readonly type: "string";
            readonly minLength: 1;
        };
        readonly pendingLabel: {
            readonly type: "string";
            readonly minLength: 1;
        };
        readonly successMessage: {
            readonly type: "string";
            readonly minLength: 1;
        };
        readonly failureMessage: {
            readonly type: "string";
            readonly minLength: 1;
        };
        readonly confirmation: {
            readonly type: "object";
            readonly additionalProperties: false;
            readonly required: readonly ["heading", "body", "confirmLabel", "cancelLabel"];
            readonly properties: {
                readonly 'x-generation': {
                    readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                };
                readonly heading: {
                    readonly type: "string";
                    readonly minLength: 1;
                };
                readonly body: {
                    readonly type: "string";
                    readonly minLength: 1;
                };
                readonly confirmLabel: {
                    readonly type: "string";
                    readonly minLength: 1;
                };
                readonly cancelLabel: {
                    readonly type: "string";
                    readonly minLength: 1;
                };
            };
        };
    };
};
export declare const ENTITY_CLOSURE_GUARD_CONFIG_SCHEMA: {
    readonly type: "object";
    readonly additionalProperties: false;
    readonly required: readonly ["heading", "referencedGuardMessage", "closedOnLabel", "closeConfirmation"];
    readonly properties: {
        readonly 'x-generation': {
            readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
        };
        readonly emptyWhen: {
            readonly type: "object";
            readonly additionalProperties: false;
            readonly required: readonly ["inputName"];
            readonly properties: {
                readonly inputName: {
                    readonly type: "string";
                    readonly minLength: 1;
                };
                readonly path: {
                    readonly anyOf: readonly [{
                        readonly const: "";
                    }, {
                        readonly type: "string";
                        readonly pattern: "^(?!.*(?:^|\\.)(?:__proto__|prototype|constructor)(?:\\.|$))[a-zA-Z0-9_-]+(\\.[a-zA-Z0-9_-]+)*$";
                    }];
                };
            };
        };
        readonly stateViews: {
            readonly type: "object";
            readonly additionalProperties: false;
            readonly properties: {
                readonly loading: {
                    readonly type: "object";
                    readonly additionalProperties: false;
                    readonly properties: {
                        readonly actions: {
                            readonly type: "array";
                            readonly items: {
                                readonly oneOf: readonly [{
                                    readonly type: "object";
                                    readonly additionalProperties: false;
                                    readonly required: readonly ["kind", "label"];
                                    readonly properties: {
                                        readonly 'x-generation': {
                                            readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                        };
                                        readonly kind: {
                                            readonly const: "retry";
                                        };
                                        readonly label: {
                                            readonly type: "string";
                                            readonly minLength: 1;
                                        };
                                        readonly emphasis: {
                                            readonly enum: readonly ["primary", "secondary", "danger"];
                                        };
                                    };
                                }, {
                                    readonly type: "object";
                                    readonly additionalProperties: false;
                                    readonly required: readonly ["kind", "outputName"];
                                    readonly properties: {
                                        readonly 'x-generation': {
                                            readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                        };
                                        readonly kind: {
                                            readonly const: "output";
                                        };
                                        readonly outputName: {
                                            readonly type: "string";
                                            readonly minLength: 1;
                                        };
                                        readonly emphasis: {
                                            readonly enum: readonly ["primary", "secondary", "danger"];
                                        };
                                    };
                                }];
                            };
                        };
                        readonly 'x-generation': {
                            readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                        };
                        readonly heading: {
                            readonly type: "string";
                            readonly minLength: 1;
                        };
                        readonly body: {
                            readonly type: "string";
                            readonly minLength: 1;
                        };
                    };
                };
                readonly empty: {
                    readonly type: "object";
                    readonly additionalProperties: false;
                    readonly properties: {
                        readonly actions: {
                            readonly type: "array";
                            readonly items: {
                                readonly oneOf: readonly [{
                                    readonly type: "object";
                                    readonly additionalProperties: false;
                                    readonly required: readonly ["kind", "label"];
                                    readonly properties: {
                                        readonly 'x-generation': {
                                            readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                        };
                                        readonly kind: {
                                            readonly const: "retry";
                                        };
                                        readonly label: {
                                            readonly type: "string";
                                            readonly minLength: 1;
                                        };
                                        readonly emphasis: {
                                            readonly enum: readonly ["primary", "secondary", "danger"];
                                        };
                                    };
                                }, {
                                    readonly type: "object";
                                    readonly additionalProperties: false;
                                    readonly required: readonly ["kind", "outputName"];
                                    readonly properties: {
                                        readonly 'x-generation': {
                                            readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                        };
                                        readonly kind: {
                                            readonly const: "output";
                                        };
                                        readonly outputName: {
                                            readonly type: "string";
                                            readonly minLength: 1;
                                        };
                                        readonly emphasis: {
                                            readonly enum: readonly ["primary", "secondary", "danger"];
                                        };
                                    };
                                }];
                            };
                        };
                        readonly 'x-generation': {
                            readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                        };
                        readonly heading: {
                            readonly type: "string";
                            readonly minLength: 1;
                        };
                        readonly body: {
                            readonly type: "string";
                            readonly minLength: 1;
                        };
                    };
                };
                readonly unavailable: {
                    readonly type: "object";
                    readonly additionalProperties: false;
                    readonly properties: {
                        readonly actions: {
                            readonly type: "array";
                            readonly items: {
                                readonly oneOf: readonly [{
                                    readonly type: "object";
                                    readonly additionalProperties: false;
                                    readonly required: readonly ["kind", "label"];
                                    readonly properties: {
                                        readonly 'x-generation': {
                                            readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                        };
                                        readonly kind: {
                                            readonly const: "retry";
                                        };
                                        readonly label: {
                                            readonly type: "string";
                                            readonly minLength: 1;
                                        };
                                        readonly emphasis: {
                                            readonly enum: readonly ["primary", "secondary", "danger"];
                                        };
                                    };
                                }, {
                                    readonly type: "object";
                                    readonly additionalProperties: false;
                                    readonly required: readonly ["kind", "outputName"];
                                    readonly properties: {
                                        readonly 'x-generation': {
                                            readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                        };
                                        readonly kind: {
                                            readonly const: "output";
                                        };
                                        readonly outputName: {
                                            readonly type: "string";
                                            readonly minLength: 1;
                                        };
                                        readonly emphasis: {
                                            readonly enum: readonly ["primary", "secondary", "danger"];
                                        };
                                    };
                                }];
                            };
                        };
                        readonly 'x-generation': {
                            readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                        };
                        readonly heading: {
                            readonly type: "string";
                            readonly minLength: 1;
                        };
                        readonly body: {
                            readonly type: "string";
                            readonly minLength: 1;
                        };
                    };
                };
                readonly error: {
                    readonly type: "object";
                    readonly additionalProperties: false;
                    readonly properties: {
                        readonly actions: {
                            readonly type: "array";
                            readonly items: {
                                readonly oneOf: readonly [{
                                    readonly type: "object";
                                    readonly additionalProperties: false;
                                    readonly required: readonly ["kind", "label"];
                                    readonly properties: {
                                        readonly 'x-generation': {
                                            readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                        };
                                        readonly kind: {
                                            readonly const: "retry";
                                        };
                                        readonly label: {
                                            readonly type: "string";
                                            readonly minLength: 1;
                                        };
                                        readonly emphasis: {
                                            readonly enum: readonly ["primary", "secondary", "danger"];
                                        };
                                    };
                                }, {
                                    readonly type: "object";
                                    readonly additionalProperties: false;
                                    readonly required: readonly ["kind", "outputName"];
                                    readonly properties: {
                                        readonly 'x-generation': {
                                            readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                        };
                                        readonly kind: {
                                            readonly const: "output";
                                        };
                                        readonly outputName: {
                                            readonly type: "string";
                                            readonly minLength: 1;
                                        };
                                        readonly emphasis: {
                                            readonly enum: readonly ["primary", "secondary", "danger"];
                                        };
                                    };
                                }];
                            };
                        };
                        readonly 'x-generation': {
                            readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                        };
                        readonly heading: {
                            readonly type: "string";
                            readonly minLength: 1;
                        };
                        readonly body: {
                            readonly type: "string";
                            readonly minLength: 1;
                        };
                    };
                };
            };
        };
        readonly heading: {
            readonly type: "string";
            readonly minLength: 1;
        };
        readonly referencedGuardMessage: {
            readonly type: "string";
            readonly minLength: 1;
        };
        readonly closedOnLabel: {
            readonly type: "string";
            readonly minLength: 1;
        };
        readonly reasonLabel: {
            readonly type: "string";
            readonly minLength: 1;
        };
        readonly requireReason: {
            readonly type: "boolean";
        };
        readonly alreadyClosedMessage: {
            readonly type: "string";
            readonly minLength: 1;
        };
        readonly unavailableMessage: {
            readonly type: "string";
            readonly minLength: 1;
        };
        readonly closeConfirmation: {
            readonly type: "object";
            readonly additionalProperties: false;
            readonly required: readonly ["heading", "body", "confirmLabel", "cancelLabel"];
            readonly properties: {
                readonly 'x-generation': {
                    readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                };
                readonly heading: {
                    readonly type: "string";
                    readonly minLength: 1;
                };
                readonly body: {
                    readonly type: "string";
                    readonly minLength: 1;
                };
                readonly confirmLabel: {
                    readonly type: "string";
                    readonly minLength: 1;
                };
                readonly cancelLabel: {
                    readonly type: "string";
                    readonly minLength: 1;
                };
            };
        };
        readonly removeConfirmation: {
            readonly type: "object";
            readonly additionalProperties: false;
            readonly required: readonly ["heading", "body", "confirmLabel", "cancelLabel"];
            readonly properties: {
                readonly 'x-generation': {
                    readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                };
                readonly heading: {
                    readonly type: "string";
                    readonly minLength: 1;
                };
                readonly body: {
                    readonly type: "string";
                    readonly minLength: 1;
                };
                readonly confirmLabel: {
                    readonly type: "string";
                    readonly minLength: 1;
                };
                readonly cancelLabel: {
                    readonly type: "string";
                    readonly minLength: 1;
                };
            };
        };
        readonly pendingLabel: {
            readonly type: "string";
            readonly minLength: 1;
        };
        readonly successMessage: {
            readonly type: "string";
            readonly minLength: 1;
        };
        readonly failureMessage: {
            readonly type: "string";
            readonly minLength: 1;
        };
    };
};
export declare const AUTHORIZED_EXPORT_CONFIG_SCHEMA: {
    readonly type: "object";
    readonly additionalProperties: false;
    readonly required: readonly ["heading", "formatLabel", "unauthorizedMessage", "formats"];
    readonly properties: {
        readonly 'x-generation': {
            readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
        };
        readonly emptyWhen: {
            readonly type: "object";
            readonly additionalProperties: false;
            readonly required: readonly ["inputName"];
            readonly properties: {
                readonly inputName: {
                    readonly type: "string";
                    readonly minLength: 1;
                };
                readonly path: {
                    readonly anyOf: readonly [{
                        readonly const: "";
                    }, {
                        readonly type: "string";
                        readonly pattern: "^(?!.*(?:^|\\.)(?:__proto__|prototype|constructor)(?:\\.|$))[a-zA-Z0-9_-]+(\\.[a-zA-Z0-9_-]+)*$";
                    }];
                };
            };
        };
        readonly stateViews: {
            readonly type: "object";
            readonly additionalProperties: false;
            readonly properties: {
                readonly loading: {
                    readonly type: "object";
                    readonly additionalProperties: false;
                    readonly properties: {
                        readonly actions: {
                            readonly type: "array";
                            readonly items: {
                                readonly oneOf: readonly [{
                                    readonly type: "object";
                                    readonly additionalProperties: false;
                                    readonly required: readonly ["kind", "label"];
                                    readonly properties: {
                                        readonly 'x-generation': {
                                            readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                        };
                                        readonly kind: {
                                            readonly const: "retry";
                                        };
                                        readonly label: {
                                            readonly type: "string";
                                            readonly minLength: 1;
                                        };
                                        readonly emphasis: {
                                            readonly enum: readonly ["primary", "secondary", "danger"];
                                        };
                                    };
                                }, {
                                    readonly type: "object";
                                    readonly additionalProperties: false;
                                    readonly required: readonly ["kind", "outputName"];
                                    readonly properties: {
                                        readonly 'x-generation': {
                                            readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                        };
                                        readonly kind: {
                                            readonly const: "output";
                                        };
                                        readonly outputName: {
                                            readonly type: "string";
                                            readonly minLength: 1;
                                        };
                                        readonly emphasis: {
                                            readonly enum: readonly ["primary", "secondary", "danger"];
                                        };
                                    };
                                }];
                            };
                        };
                        readonly 'x-generation': {
                            readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                        };
                        readonly heading: {
                            readonly type: "string";
                            readonly minLength: 1;
                        };
                        readonly body: {
                            readonly type: "string";
                            readonly minLength: 1;
                        };
                    };
                };
                readonly empty: {
                    readonly type: "object";
                    readonly additionalProperties: false;
                    readonly properties: {
                        readonly actions: {
                            readonly type: "array";
                            readonly items: {
                                readonly oneOf: readonly [{
                                    readonly type: "object";
                                    readonly additionalProperties: false;
                                    readonly required: readonly ["kind", "label"];
                                    readonly properties: {
                                        readonly 'x-generation': {
                                            readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                        };
                                        readonly kind: {
                                            readonly const: "retry";
                                        };
                                        readonly label: {
                                            readonly type: "string";
                                            readonly minLength: 1;
                                        };
                                        readonly emphasis: {
                                            readonly enum: readonly ["primary", "secondary", "danger"];
                                        };
                                    };
                                }, {
                                    readonly type: "object";
                                    readonly additionalProperties: false;
                                    readonly required: readonly ["kind", "outputName"];
                                    readonly properties: {
                                        readonly 'x-generation': {
                                            readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                        };
                                        readonly kind: {
                                            readonly const: "output";
                                        };
                                        readonly outputName: {
                                            readonly type: "string";
                                            readonly minLength: 1;
                                        };
                                        readonly emphasis: {
                                            readonly enum: readonly ["primary", "secondary", "danger"];
                                        };
                                    };
                                }];
                            };
                        };
                        readonly 'x-generation': {
                            readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                        };
                        readonly heading: {
                            readonly type: "string";
                            readonly minLength: 1;
                        };
                        readonly body: {
                            readonly type: "string";
                            readonly minLength: 1;
                        };
                    };
                };
                readonly unavailable: {
                    readonly type: "object";
                    readonly additionalProperties: false;
                    readonly properties: {
                        readonly actions: {
                            readonly type: "array";
                            readonly items: {
                                readonly oneOf: readonly [{
                                    readonly type: "object";
                                    readonly additionalProperties: false;
                                    readonly required: readonly ["kind", "label"];
                                    readonly properties: {
                                        readonly 'x-generation': {
                                            readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                        };
                                        readonly kind: {
                                            readonly const: "retry";
                                        };
                                        readonly label: {
                                            readonly type: "string";
                                            readonly minLength: 1;
                                        };
                                        readonly emphasis: {
                                            readonly enum: readonly ["primary", "secondary", "danger"];
                                        };
                                    };
                                }, {
                                    readonly type: "object";
                                    readonly additionalProperties: false;
                                    readonly required: readonly ["kind", "outputName"];
                                    readonly properties: {
                                        readonly 'x-generation': {
                                            readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                        };
                                        readonly kind: {
                                            readonly const: "output";
                                        };
                                        readonly outputName: {
                                            readonly type: "string";
                                            readonly minLength: 1;
                                        };
                                        readonly emphasis: {
                                            readonly enum: readonly ["primary", "secondary", "danger"];
                                        };
                                    };
                                }];
                            };
                        };
                        readonly 'x-generation': {
                            readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                        };
                        readonly heading: {
                            readonly type: "string";
                            readonly minLength: 1;
                        };
                        readonly body: {
                            readonly type: "string";
                            readonly minLength: 1;
                        };
                    };
                };
                readonly error: {
                    readonly type: "object";
                    readonly additionalProperties: false;
                    readonly properties: {
                        readonly actions: {
                            readonly type: "array";
                            readonly items: {
                                readonly oneOf: readonly [{
                                    readonly type: "object";
                                    readonly additionalProperties: false;
                                    readonly required: readonly ["kind", "label"];
                                    readonly properties: {
                                        readonly 'x-generation': {
                                            readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                        };
                                        readonly kind: {
                                            readonly const: "retry";
                                        };
                                        readonly label: {
                                            readonly type: "string";
                                            readonly minLength: 1;
                                        };
                                        readonly emphasis: {
                                            readonly enum: readonly ["primary", "secondary", "danger"];
                                        };
                                    };
                                }, {
                                    readonly type: "object";
                                    readonly additionalProperties: false;
                                    readonly required: readonly ["kind", "outputName"];
                                    readonly properties: {
                                        readonly 'x-generation': {
                                            readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                        };
                                        readonly kind: {
                                            readonly const: "output";
                                        };
                                        readonly outputName: {
                                            readonly type: "string";
                                            readonly minLength: 1;
                                        };
                                        readonly emphasis: {
                                            readonly enum: readonly ["primary", "secondary", "danger"];
                                        };
                                    };
                                }];
                            };
                        };
                        readonly 'x-generation': {
                            readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                        };
                        readonly heading: {
                            readonly type: "string";
                            readonly minLength: 1;
                        };
                        readonly body: {
                            readonly type: "string";
                            readonly minLength: 1;
                        };
                    };
                };
            };
        };
        readonly heading: {
            readonly type: "string";
            readonly minLength: 1;
        };
        readonly description: {
            readonly type: "string";
            readonly minLength: 1;
        };
        readonly formatLabel: {
            readonly type: "string";
            readonly minLength: 1;
        };
        readonly unauthorizedMessage: {
            readonly type: "string";
            readonly minLength: 1;
        };
        readonly emptyMessage: {
            readonly type: "string";
            readonly minLength: 1;
        };
        readonly downloadLabel: {
            readonly type: "string";
            readonly minLength: 1;
        };
        readonly formats: {
            readonly type: "array";
            readonly minItems: 1;
            readonly items: {
                readonly type: "object";
                readonly additionalProperties: false;
                readonly required: readonly ["id", "label"];
                readonly properties: {
                    readonly 'x-generation': {
                        readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                    };
                    readonly id: {
                        readonly type: "string";
                        readonly pattern: "^[a-zA-Z][a-zA-Z0-9_-]*$";
                    };
                    readonly label: {
                        readonly type: "string";
                        readonly minLength: 1;
                    };
                    readonly mediaType: {
                        readonly type: "string";
                        readonly minLength: 1;
                    };
                };
            };
        };
        readonly confirmation: {
            readonly type: "object";
            readonly additionalProperties: false;
            readonly required: readonly ["heading", "body", "confirmLabel", "cancelLabel"];
            readonly properties: {
                readonly 'x-generation': {
                    readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                };
                readonly heading: {
                    readonly type: "string";
                    readonly minLength: 1;
                };
                readonly body: {
                    readonly type: "string";
                    readonly minLength: 1;
                };
                readonly confirmLabel: {
                    readonly type: "string";
                    readonly minLength: 1;
                };
                readonly cancelLabel: {
                    readonly type: "string";
                    readonly minLength: 1;
                };
            };
        };
        readonly pendingLabel: {
            readonly type: "string";
            readonly minLength: 1;
        };
        readonly successMessage: {
            readonly type: "string";
            readonly minLength: 1;
        };
        readonly failureMessage: {
            readonly type: "string";
            readonly minLength: 1;
        };
    };
};
export declare const REVIEW_QUEUE_WIDGET_SHAPE: {
    readonly widgetName: "ReviewQueue";
    readonly props: {
        readonly type: "object";
        readonly additionalProperties: false;
        readonly required: readonly ["columns", "rowActions"];
        readonly properties: {
            readonly 'x-generation': {
                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
            };
            readonly emptyWhen: {
                readonly type: "object";
                readonly additionalProperties: false;
                readonly required: readonly ["inputName"];
                readonly properties: {
                    readonly inputName: {
                        readonly type: "string";
                        readonly minLength: 1;
                    };
                    readonly path: {
                        readonly anyOf: readonly [{
                            readonly const: "";
                        }, {
                            readonly type: "string";
                            readonly pattern: "^(?!.*(?:^|\\.)(?:__proto__|prototype|constructor)(?:\\.|$))[a-zA-Z0-9_-]+(\\.[a-zA-Z0-9_-]+)*$";
                        }];
                    };
                };
            };
            readonly stateViews: {
                readonly type: "object";
                readonly additionalProperties: false;
                readonly properties: {
                    readonly loading: {
                        readonly type: "object";
                        readonly additionalProperties: false;
                        readonly properties: {
                            readonly actions: {
                                readonly type: "array";
                                readonly items: {
                                    readonly oneOf: readonly [{
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "label"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "retry";
                                            };
                                            readonly label: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }, {
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "outputName"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "output";
                                            };
                                            readonly outputName: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }];
                                };
                            };
                            readonly 'x-generation': {
                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                            };
                            readonly heading: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                            readonly body: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                        };
                    };
                    readonly empty: {
                        readonly type: "object";
                        readonly additionalProperties: false;
                        readonly properties: {
                            readonly actions: {
                                readonly type: "array";
                                readonly items: {
                                    readonly oneOf: readonly [{
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "label"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "retry";
                                            };
                                            readonly label: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }, {
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "outputName"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "output";
                                            };
                                            readonly outputName: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }];
                                };
                            };
                            readonly 'x-generation': {
                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                            };
                            readonly heading: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                            readonly body: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                        };
                    };
                    readonly unavailable: {
                        readonly type: "object";
                        readonly additionalProperties: false;
                        readonly properties: {
                            readonly actions: {
                                readonly type: "array";
                                readonly items: {
                                    readonly oneOf: readonly [{
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "label"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "retry";
                                            };
                                            readonly label: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }, {
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "outputName"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "output";
                                            };
                                            readonly outputName: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }];
                                };
                            };
                            readonly 'x-generation': {
                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                            };
                            readonly heading: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                            readonly body: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                        };
                    };
                    readonly error: {
                        readonly type: "object";
                        readonly additionalProperties: false;
                        readonly properties: {
                            readonly actions: {
                                readonly type: "array";
                                readonly items: {
                                    readonly oneOf: readonly [{
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "label"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "retry";
                                            };
                                            readonly label: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }, {
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "outputName"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "output";
                                            };
                                            readonly outputName: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }];
                                };
                            };
                            readonly 'x-generation': {
                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                            };
                            readonly heading: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                            readonly body: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                        };
                    };
                };
            };
            readonly heading: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly caption: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly emptyMessage: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly filterLabel: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly allStatusesLabel: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly commentLabel: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly commentPlaceholder: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly rowKey: {
                readonly type: "string";
                readonly pattern: "^(?!.*(?:^|\\.)(?:__proto__|prototype|constructor)(?:\\.|$))[a-zA-Z0-9_-]+(\\.[a-zA-Z0-9_-]+)*$";
            };
            readonly rowHeaderKey: {
                readonly type: "string";
                readonly pattern: "^(?!.*(?:^|\\.)(?:__proto__|prototype|constructor)(?:\\.|$))[a-zA-Z0-9_-]+(\\.[a-zA-Z0-9_-]+)*$";
            };
            readonly statusKey: {
                readonly type: "string";
                readonly pattern: "^(?!.*(?:^|\\.)(?:__proto__|prototype|constructor)(?:\\.|$))[a-zA-Z0-9_-]+(\\.[a-zA-Z0-9_-]+)*$";
            };
            readonly columns: {
                readonly type: "array";
                readonly minItems: 1;
                readonly items: {
                    readonly type: "object";
                    readonly additionalProperties: false;
                    readonly required: readonly ["id", "key", "label"];
                    readonly properties: {
                        readonly 'x-generation': {
                            readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                        };
                        readonly id: {
                            readonly type: "string";
                            readonly pattern: "^[a-zA-Z][a-zA-Z0-9_-]*$";
                        };
                        readonly key: {
                            readonly type: "string";
                            readonly pattern: "^(?!.*(?:^|\\.)(?:__proto__|prototype|constructor)(?:\\.|$))[a-zA-Z0-9_-]+(\\.[a-zA-Z0-9_-]+)*$";
                        };
                        readonly label: {
                            readonly type: "string";
                            readonly minLength: 1;
                        };
                        readonly numeric: {
                            readonly type: "boolean";
                        };
                    };
                };
            };
            readonly statuses: {
                readonly type: "array";
                readonly items: {
                    readonly type: "object";
                    readonly additionalProperties: false;
                    readonly required: readonly ["value", "label"];
                    readonly properties: {
                        readonly 'x-generation': {
                            readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                        };
                        readonly value: {
                            readonly type: "string";
                            readonly minLength: 1;
                        };
                        readonly label: {
                            readonly type: "string";
                            readonly minLength: 1;
                        };
                    };
                };
            };
            readonly rowActions: {
                readonly type: "array";
                readonly minItems: 1;
                readonly items: {
                    readonly type: "object";
                    readonly additionalProperties: false;
                    readonly required: readonly ["id", "outputName"];
                    readonly properties: {
                        readonly 'x-generation': {
                            readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                        };
                        readonly id: {
                            readonly type: "string";
                            readonly pattern: "^[a-zA-Z][a-zA-Z0-9_-]*$";
                        };
                        readonly outputName: {
                            readonly type: "string";
                            readonly minLength: 1;
                        };
                        readonly emphasis: {
                            readonly enum: readonly ["primary", "secondary", "danger"];
                        };
                        readonly allowedStatuses: {
                            readonly type: "array";
                            readonly minItems: 1;
                            readonly items: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                        };
                        readonly requireComment: {
                            readonly type: "boolean";
                        };
                        readonly commentField: {
                            readonly type: "string";
                            readonly pattern: "^[a-zA-Z][a-zA-Z0-9_-]*$";
                        };
                        readonly payload: {
                            readonly type: "object";
                            readonly propertyNames: {
                                readonly type: "string";
                                readonly pattern: "^[a-zA-Z][a-zA-Z0-9_-]*$";
                            };
                            readonly additionalProperties: {
                                readonly type: "object";
                                readonly additionalProperties: false;
                                readonly required: readonly ["path"];
                                readonly properties: {
                                    readonly path: {
                                        readonly anyOf: readonly [{
                                            readonly const: "";
                                        }, {
                                            readonly type: "string";
                                            readonly pattern: "^(?!.*(?:^|\\.)(?:__proto__|prototype|constructor)(?:\\.|$))[a-zA-Z0-9_-]+(\\.[a-zA-Z0-9_-]+)*$";
                                        }];
                                    };
                                };
                            };
                        };
                        readonly pendingLabel: {
                            readonly type: "string";
                            readonly minLength: 1;
                        };
                        readonly successMessage: {
                            readonly type: "string";
                            readonly minLength: 1;
                        };
                        readonly failureMessage: {
                            readonly type: "string";
                            readonly minLength: 1;
                        };
                        readonly confirmation: {
                            readonly type: "object";
                            readonly additionalProperties: false;
                            readonly required: readonly ["heading", "body", "confirmLabel", "cancelLabel"];
                            readonly properties: {
                                readonly 'x-generation': {
                                    readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                };
                                readonly heading: {
                                    readonly type: "string";
                                    readonly minLength: 1;
                                };
                                readonly body: {
                                    readonly type: "string";
                                    readonly minLength: 1;
                                };
                                readonly confirmLabel: {
                                    readonly type: "string";
                                    readonly minLength: 1;
                                };
                                readonly cancelLabel: {
                                    readonly type: "string";
                                    readonly minLength: 1;
                                };
                            };
                        };
                    };
                };
            };
        };
    };
    readonly dataInputs: readonly [{
        readonly name: "items";
        readonly required: true;
    }];
    readonly actionOutputs: readonly [{
        readonly name: "inspect";
    }, {
        readonly name: "approve";
    }, {
        readonly name: "return";
    }, {
        readonly name: "reopen";
    }];
    readonly childrenPolicy: "none";
    readonly deliveryContractId: "@formspec-org/surface-react/ReviewQueue@0.1";
    readonly renderedConfigNodes: readonly [{
        readonly pointerPattern: "";
        readonly kind: "review-queue";
    }, {
        readonly pointerPattern: "/columns/*";
        readonly kind: "review-queue-column";
    }, {
        readonly pointerPattern: "/statuses/*";
        readonly kind: "review-queue-status";
    }, {
        readonly pointerPattern: "/rowActions/*";
        readonly kind: "review-queue-row-action";
    }, {
        readonly pointerPattern: "/rowActions/*/confirmation";
        readonly kind: "review-queue-action-confirmation";
    }, {
        readonly pointerPattern: "/stateViews/*";
        readonly kind: "module-widget-state-view";
    }, {
        readonly pointerPattern: "/stateViews/*/actions/*";
        readonly kind: "module-widget-state-action";
    }];
};
export declare const DESIGNATION_CONFIRMATION_WIDGET_SHAPE: {
    readonly widgetName: "DesignationConfirmation";
    readonly props: {
        readonly type: "object";
        readonly additionalProperties: false;
        readonly required: readonly ["heading", "statement", "acknowledgementLabel"];
        readonly properties: {
            readonly 'x-generation': {
                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
            };
            readonly emptyWhen: {
                readonly type: "object";
                readonly additionalProperties: false;
                readonly required: readonly ["inputName"];
                readonly properties: {
                    readonly inputName: {
                        readonly type: "string";
                        readonly minLength: 1;
                    };
                    readonly path: {
                        readonly anyOf: readonly [{
                            readonly const: "";
                        }, {
                            readonly type: "string";
                            readonly pattern: "^(?!.*(?:^|\\.)(?:__proto__|prototype|constructor)(?:\\.|$))[a-zA-Z0-9_-]+(\\.[a-zA-Z0-9_-]+)*$";
                        }];
                    };
                };
            };
            readonly stateViews: {
                readonly type: "object";
                readonly additionalProperties: false;
                readonly properties: {
                    readonly loading: {
                        readonly type: "object";
                        readonly additionalProperties: false;
                        readonly properties: {
                            readonly actions: {
                                readonly type: "array";
                                readonly items: {
                                    readonly oneOf: readonly [{
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "label"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "retry";
                                            };
                                            readonly label: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }, {
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "outputName"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "output";
                                            };
                                            readonly outputName: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }];
                                };
                            };
                            readonly 'x-generation': {
                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                            };
                            readonly heading: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                            readonly body: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                        };
                    };
                    readonly empty: {
                        readonly type: "object";
                        readonly additionalProperties: false;
                        readonly properties: {
                            readonly actions: {
                                readonly type: "array";
                                readonly items: {
                                    readonly oneOf: readonly [{
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "label"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "retry";
                                            };
                                            readonly label: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }, {
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "outputName"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "output";
                                            };
                                            readonly outputName: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }];
                                };
                            };
                            readonly 'x-generation': {
                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                            };
                            readonly heading: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                            readonly body: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                        };
                    };
                    readonly unavailable: {
                        readonly type: "object";
                        readonly additionalProperties: false;
                        readonly properties: {
                            readonly actions: {
                                readonly type: "array";
                                readonly items: {
                                    readonly oneOf: readonly [{
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "label"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "retry";
                                            };
                                            readonly label: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }, {
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "outputName"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "output";
                                            };
                                            readonly outputName: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }];
                                };
                            };
                            readonly 'x-generation': {
                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                            };
                            readonly heading: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                            readonly body: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                        };
                    };
                    readonly error: {
                        readonly type: "object";
                        readonly additionalProperties: false;
                        readonly properties: {
                            readonly actions: {
                                readonly type: "array";
                                readonly items: {
                                    readonly oneOf: readonly [{
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "label"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "retry";
                                            };
                                            readonly label: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }, {
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "outputName"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "output";
                                            };
                                            readonly outputName: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }];
                                };
                            };
                            readonly 'x-generation': {
                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                            };
                            readonly heading: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                            readonly body: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                        };
                    };
                };
            };
            readonly heading: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly statement: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly acknowledgementLabel: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly confirmOutputName: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly declineOutputName: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly summaryFields: {
                readonly type: "array";
                readonly items: {
                    readonly type: "object";
                    readonly additionalProperties: false;
                    readonly required: readonly ["id", "label", "path"];
                    readonly properties: {
                        readonly 'x-generation': {
                            readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                        };
                        readonly id: {
                            readonly type: "string";
                            readonly pattern: "^[a-zA-Z][a-zA-Z0-9_-]*$";
                        };
                        readonly label: {
                            readonly type: "string";
                            readonly minLength: 1;
                        };
                        readonly path: {
                            readonly type: "string";
                            readonly pattern: "^(?!.*(?:^|\\.)(?:__proto__|prototype|constructor)(?:\\.|$))[a-zA-Z0-9_-]+(\\.[a-zA-Z0-9_-]+)*$";
                        };
                    };
                };
            };
            readonly requireNoteOnDecline: {
                readonly type: "boolean";
            };
            readonly noteLabel: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly unavailableMessage: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly pendingLabel: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly successMessage: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly failureMessage: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly confirmation: {
                readonly type: "object";
                readonly additionalProperties: false;
                readonly required: readonly ["heading", "body", "confirmLabel", "cancelLabel"];
                readonly properties: {
                    readonly 'x-generation': {
                        readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                    };
                    readonly heading: {
                        readonly type: "string";
                        readonly minLength: 1;
                    };
                    readonly body: {
                        readonly type: "string";
                        readonly minLength: 1;
                    };
                    readonly confirmLabel: {
                        readonly type: "string";
                        readonly minLength: 1;
                    };
                    readonly cancelLabel: {
                        readonly type: "string";
                        readonly minLength: 1;
                    };
                };
            };
        };
    };
    readonly dataInputs: readonly [{
        readonly name: "designation";
        readonly required: true;
    }, {
        readonly name: "actor";
        readonly required: true;
    }];
    readonly actionOutputs: readonly [{
        readonly name: "confirm";
    }, {
        readonly name: "decline";
    }];
    readonly childrenPolicy: "none";
    readonly deliveryContractId: "@formspec-org/surface-react/DesignationConfirmation@0.1";
    readonly renderedConfigNodes: readonly [{
        readonly pointerPattern: "";
        readonly kind: "designation-confirmation";
    }, {
        readonly pointerPattern: "/summaryFields/*";
        readonly kind: "designation-confirmation-field";
    }, {
        readonly pointerPattern: "/confirmation";
        readonly kind: "designation-confirmation-dialog";
    }, {
        readonly pointerPattern: "/stateViews/*";
        readonly kind: "module-widget-state-view";
    }, {
        readonly pointerPattern: "/stateViews/*/actions/*";
        readonly kind: "module-widget-state-action";
    }];
};
export declare const ENTITY_CLOSURE_GUARD_WIDGET_SHAPE: {
    readonly widgetName: "EntityClosureGuard";
    readonly props: {
        readonly type: "object";
        readonly additionalProperties: false;
        readonly required: readonly ["heading", "referencedGuardMessage", "closedOnLabel", "closeConfirmation"];
        readonly properties: {
            readonly 'x-generation': {
                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
            };
            readonly emptyWhen: {
                readonly type: "object";
                readonly additionalProperties: false;
                readonly required: readonly ["inputName"];
                readonly properties: {
                    readonly inputName: {
                        readonly type: "string";
                        readonly minLength: 1;
                    };
                    readonly path: {
                        readonly anyOf: readonly [{
                            readonly const: "";
                        }, {
                            readonly type: "string";
                            readonly pattern: "^(?!.*(?:^|\\.)(?:__proto__|prototype|constructor)(?:\\.|$))[a-zA-Z0-9_-]+(\\.[a-zA-Z0-9_-]+)*$";
                        }];
                    };
                };
            };
            readonly stateViews: {
                readonly type: "object";
                readonly additionalProperties: false;
                readonly properties: {
                    readonly loading: {
                        readonly type: "object";
                        readonly additionalProperties: false;
                        readonly properties: {
                            readonly actions: {
                                readonly type: "array";
                                readonly items: {
                                    readonly oneOf: readonly [{
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "label"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "retry";
                                            };
                                            readonly label: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }, {
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "outputName"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "output";
                                            };
                                            readonly outputName: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }];
                                };
                            };
                            readonly 'x-generation': {
                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                            };
                            readonly heading: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                            readonly body: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                        };
                    };
                    readonly empty: {
                        readonly type: "object";
                        readonly additionalProperties: false;
                        readonly properties: {
                            readonly actions: {
                                readonly type: "array";
                                readonly items: {
                                    readonly oneOf: readonly [{
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "label"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "retry";
                                            };
                                            readonly label: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }, {
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "outputName"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "output";
                                            };
                                            readonly outputName: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }];
                                };
                            };
                            readonly 'x-generation': {
                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                            };
                            readonly heading: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                            readonly body: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                        };
                    };
                    readonly unavailable: {
                        readonly type: "object";
                        readonly additionalProperties: false;
                        readonly properties: {
                            readonly actions: {
                                readonly type: "array";
                                readonly items: {
                                    readonly oneOf: readonly [{
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "label"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "retry";
                                            };
                                            readonly label: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }, {
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "outputName"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "output";
                                            };
                                            readonly outputName: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }];
                                };
                            };
                            readonly 'x-generation': {
                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                            };
                            readonly heading: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                            readonly body: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                        };
                    };
                    readonly error: {
                        readonly type: "object";
                        readonly additionalProperties: false;
                        readonly properties: {
                            readonly actions: {
                                readonly type: "array";
                                readonly items: {
                                    readonly oneOf: readonly [{
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "label"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "retry";
                                            };
                                            readonly label: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }, {
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "outputName"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "output";
                                            };
                                            readonly outputName: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }];
                                };
                            };
                            readonly 'x-generation': {
                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                            };
                            readonly heading: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                            readonly body: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                        };
                    };
                };
            };
            readonly heading: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly referencedGuardMessage: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly closedOnLabel: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly reasonLabel: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly requireReason: {
                readonly type: "boolean";
            };
            readonly alreadyClosedMessage: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly unavailableMessage: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly closeConfirmation: {
                readonly type: "object";
                readonly additionalProperties: false;
                readonly required: readonly ["heading", "body", "confirmLabel", "cancelLabel"];
                readonly properties: {
                    readonly 'x-generation': {
                        readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                    };
                    readonly heading: {
                        readonly type: "string";
                        readonly minLength: 1;
                    };
                    readonly body: {
                        readonly type: "string";
                        readonly minLength: 1;
                    };
                    readonly confirmLabel: {
                        readonly type: "string";
                        readonly minLength: 1;
                    };
                    readonly cancelLabel: {
                        readonly type: "string";
                        readonly minLength: 1;
                    };
                };
            };
            readonly removeConfirmation: {
                readonly type: "object";
                readonly additionalProperties: false;
                readonly required: readonly ["heading", "body", "confirmLabel", "cancelLabel"];
                readonly properties: {
                    readonly 'x-generation': {
                        readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                    };
                    readonly heading: {
                        readonly type: "string";
                        readonly minLength: 1;
                    };
                    readonly body: {
                        readonly type: "string";
                        readonly minLength: 1;
                    };
                    readonly confirmLabel: {
                        readonly type: "string";
                        readonly minLength: 1;
                    };
                    readonly cancelLabel: {
                        readonly type: "string";
                        readonly minLength: 1;
                    };
                };
            };
            readonly pendingLabel: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly successMessage: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly failureMessage: {
                readonly type: "string";
                readonly minLength: 1;
            };
        };
    };
    readonly dataInputs: readonly [{
        readonly name: "entity";
        readonly required: true;
    }];
    readonly actionOutputs: readonly [{
        readonly name: "close";
    }, {
        readonly name: "remove";
    }];
    readonly childrenPolicy: "none";
    readonly deliveryContractId: "@formspec-org/surface-react/EntityClosureGuard@0.1";
    readonly renderedConfigNodes: readonly [{
        readonly pointerPattern: "";
        readonly kind: "entity-closure-guard";
    }, {
        readonly pointerPattern: "/closeConfirmation";
        readonly kind: "entity-closure-close-confirmation";
    }, {
        readonly pointerPattern: "/removeConfirmation";
        readonly kind: "entity-closure-remove-confirmation";
    }, {
        readonly pointerPattern: "/stateViews/*";
        readonly kind: "module-widget-state-view";
    }, {
        readonly pointerPattern: "/stateViews/*/actions/*";
        readonly kind: "module-widget-state-action";
    }];
};
export declare const AUTHORIZED_EXPORT_WIDGET_SHAPE: {
    readonly widgetName: "AuthorizedExport";
    readonly props: {
        readonly type: "object";
        readonly additionalProperties: false;
        readonly required: readonly ["heading", "formatLabel", "unauthorizedMessage", "formats"];
        readonly properties: {
            readonly 'x-generation': {
                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
            };
            readonly emptyWhen: {
                readonly type: "object";
                readonly additionalProperties: false;
                readonly required: readonly ["inputName"];
                readonly properties: {
                    readonly inputName: {
                        readonly type: "string";
                        readonly minLength: 1;
                    };
                    readonly path: {
                        readonly anyOf: readonly [{
                            readonly const: "";
                        }, {
                            readonly type: "string";
                            readonly pattern: "^(?!.*(?:^|\\.)(?:__proto__|prototype|constructor)(?:\\.|$))[a-zA-Z0-9_-]+(\\.[a-zA-Z0-9_-]+)*$";
                        }];
                    };
                };
            };
            readonly stateViews: {
                readonly type: "object";
                readonly additionalProperties: false;
                readonly properties: {
                    readonly loading: {
                        readonly type: "object";
                        readonly additionalProperties: false;
                        readonly properties: {
                            readonly actions: {
                                readonly type: "array";
                                readonly items: {
                                    readonly oneOf: readonly [{
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "label"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "retry";
                                            };
                                            readonly label: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }, {
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "outputName"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "output";
                                            };
                                            readonly outputName: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }];
                                };
                            };
                            readonly 'x-generation': {
                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                            };
                            readonly heading: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                            readonly body: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                        };
                    };
                    readonly empty: {
                        readonly type: "object";
                        readonly additionalProperties: false;
                        readonly properties: {
                            readonly actions: {
                                readonly type: "array";
                                readonly items: {
                                    readonly oneOf: readonly [{
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "label"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "retry";
                                            };
                                            readonly label: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }, {
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "outputName"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "output";
                                            };
                                            readonly outputName: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }];
                                };
                            };
                            readonly 'x-generation': {
                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                            };
                            readonly heading: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                            readonly body: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                        };
                    };
                    readonly unavailable: {
                        readonly type: "object";
                        readonly additionalProperties: false;
                        readonly properties: {
                            readonly actions: {
                                readonly type: "array";
                                readonly items: {
                                    readonly oneOf: readonly [{
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "label"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "retry";
                                            };
                                            readonly label: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }, {
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "outputName"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "output";
                                            };
                                            readonly outputName: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }];
                                };
                            };
                            readonly 'x-generation': {
                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                            };
                            readonly heading: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                            readonly body: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                        };
                    };
                    readonly error: {
                        readonly type: "object";
                        readonly additionalProperties: false;
                        readonly properties: {
                            readonly actions: {
                                readonly type: "array";
                                readonly items: {
                                    readonly oneOf: readonly [{
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "label"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "retry";
                                            };
                                            readonly label: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }, {
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "outputName"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "output";
                                            };
                                            readonly outputName: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }];
                                };
                            };
                            readonly 'x-generation': {
                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                            };
                            readonly heading: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                            readonly body: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                        };
                    };
                };
            };
            readonly heading: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly description: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly formatLabel: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly unauthorizedMessage: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly emptyMessage: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly downloadLabel: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly formats: {
                readonly type: "array";
                readonly minItems: 1;
                readonly items: {
                    readonly type: "object";
                    readonly additionalProperties: false;
                    readonly required: readonly ["id", "label"];
                    readonly properties: {
                        readonly 'x-generation': {
                            readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                        };
                        readonly id: {
                            readonly type: "string";
                            readonly pattern: "^[a-zA-Z][a-zA-Z0-9_-]*$";
                        };
                        readonly label: {
                            readonly type: "string";
                            readonly minLength: 1;
                        };
                        readonly mediaType: {
                            readonly type: "string";
                            readonly minLength: 1;
                        };
                    };
                };
            };
            readonly confirmation: {
                readonly type: "object";
                readonly additionalProperties: false;
                readonly required: readonly ["heading", "body", "confirmLabel", "cancelLabel"];
                readonly properties: {
                    readonly 'x-generation': {
                        readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                    };
                    readonly heading: {
                        readonly type: "string";
                        readonly minLength: 1;
                    };
                    readonly body: {
                        readonly type: "string";
                        readonly minLength: 1;
                    };
                    readonly confirmLabel: {
                        readonly type: "string";
                        readonly minLength: 1;
                    };
                    readonly cancelLabel: {
                        readonly type: "string";
                        readonly minLength: 1;
                    };
                };
            };
            readonly pendingLabel: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly successMessage: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly failureMessage: {
                readonly type: "string";
                readonly minLength: 1;
            };
        };
    };
    readonly dataInputs: readonly [{
        readonly name: "exportScope";
        readonly required: true;
    }];
    readonly actionOutputs: readonly [{
        readonly name: "export";
    }];
    readonly childrenPolicy: "none";
    readonly deliveryContractId: "@formspec-org/surface-react/AuthorizedExport@0.1";
    readonly renderedConfigNodes: readonly [{
        readonly pointerPattern: "";
        readonly kind: "authorized-export";
    }, {
        readonly pointerPattern: "/formats/*";
        readonly kind: "authorized-export-format";
    }, {
        readonly pointerPattern: "/confirmation";
        readonly kind: "authorized-export-confirmation";
    }, {
        readonly pointerPattern: "/stateViews/*";
        readonly kind: "module-widget-state-view";
    }, {
        readonly pointerPattern: "/stateViews/*/actions/*";
        readonly kind: "module-widget-state-action";
    }];
};
export declare const WORKFLOW_WIDGET_SHAPES: readonly [{
    readonly widgetName: "ReviewQueue";
    readonly props: {
        readonly type: "object";
        readonly additionalProperties: false;
        readonly required: readonly ["columns", "rowActions"];
        readonly properties: {
            readonly 'x-generation': {
                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
            };
            readonly emptyWhen: {
                readonly type: "object";
                readonly additionalProperties: false;
                readonly required: readonly ["inputName"];
                readonly properties: {
                    readonly inputName: {
                        readonly type: "string";
                        readonly minLength: 1;
                    };
                    readonly path: {
                        readonly anyOf: readonly [{
                            readonly const: "";
                        }, {
                            readonly type: "string";
                            readonly pattern: "^(?!.*(?:^|\\.)(?:__proto__|prototype|constructor)(?:\\.|$))[a-zA-Z0-9_-]+(\\.[a-zA-Z0-9_-]+)*$";
                        }];
                    };
                };
            };
            readonly stateViews: {
                readonly type: "object";
                readonly additionalProperties: false;
                readonly properties: {
                    readonly loading: {
                        readonly type: "object";
                        readonly additionalProperties: false;
                        readonly properties: {
                            readonly actions: {
                                readonly type: "array";
                                readonly items: {
                                    readonly oneOf: readonly [{
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "label"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "retry";
                                            };
                                            readonly label: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }, {
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "outputName"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "output";
                                            };
                                            readonly outputName: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }];
                                };
                            };
                            readonly 'x-generation': {
                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                            };
                            readonly heading: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                            readonly body: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                        };
                    };
                    readonly empty: {
                        readonly type: "object";
                        readonly additionalProperties: false;
                        readonly properties: {
                            readonly actions: {
                                readonly type: "array";
                                readonly items: {
                                    readonly oneOf: readonly [{
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "label"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "retry";
                                            };
                                            readonly label: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }, {
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "outputName"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "output";
                                            };
                                            readonly outputName: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }];
                                };
                            };
                            readonly 'x-generation': {
                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                            };
                            readonly heading: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                            readonly body: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                        };
                    };
                    readonly unavailable: {
                        readonly type: "object";
                        readonly additionalProperties: false;
                        readonly properties: {
                            readonly actions: {
                                readonly type: "array";
                                readonly items: {
                                    readonly oneOf: readonly [{
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "label"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "retry";
                                            };
                                            readonly label: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }, {
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "outputName"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "output";
                                            };
                                            readonly outputName: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }];
                                };
                            };
                            readonly 'x-generation': {
                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                            };
                            readonly heading: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                            readonly body: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                        };
                    };
                    readonly error: {
                        readonly type: "object";
                        readonly additionalProperties: false;
                        readonly properties: {
                            readonly actions: {
                                readonly type: "array";
                                readonly items: {
                                    readonly oneOf: readonly [{
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "label"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "retry";
                                            };
                                            readonly label: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }, {
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "outputName"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "output";
                                            };
                                            readonly outputName: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }];
                                };
                            };
                            readonly 'x-generation': {
                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                            };
                            readonly heading: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                            readonly body: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                        };
                    };
                };
            };
            readonly heading: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly caption: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly emptyMessage: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly filterLabel: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly allStatusesLabel: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly commentLabel: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly commentPlaceholder: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly rowKey: {
                readonly type: "string";
                readonly pattern: "^(?!.*(?:^|\\.)(?:__proto__|prototype|constructor)(?:\\.|$))[a-zA-Z0-9_-]+(\\.[a-zA-Z0-9_-]+)*$";
            };
            readonly rowHeaderKey: {
                readonly type: "string";
                readonly pattern: "^(?!.*(?:^|\\.)(?:__proto__|prototype|constructor)(?:\\.|$))[a-zA-Z0-9_-]+(\\.[a-zA-Z0-9_-]+)*$";
            };
            readonly statusKey: {
                readonly type: "string";
                readonly pattern: "^(?!.*(?:^|\\.)(?:__proto__|prototype|constructor)(?:\\.|$))[a-zA-Z0-9_-]+(\\.[a-zA-Z0-9_-]+)*$";
            };
            readonly columns: {
                readonly type: "array";
                readonly minItems: 1;
                readonly items: {
                    readonly type: "object";
                    readonly additionalProperties: false;
                    readonly required: readonly ["id", "key", "label"];
                    readonly properties: {
                        readonly 'x-generation': {
                            readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                        };
                        readonly id: {
                            readonly type: "string";
                            readonly pattern: "^[a-zA-Z][a-zA-Z0-9_-]*$";
                        };
                        readonly key: {
                            readonly type: "string";
                            readonly pattern: "^(?!.*(?:^|\\.)(?:__proto__|prototype|constructor)(?:\\.|$))[a-zA-Z0-9_-]+(\\.[a-zA-Z0-9_-]+)*$";
                        };
                        readonly label: {
                            readonly type: "string";
                            readonly minLength: 1;
                        };
                        readonly numeric: {
                            readonly type: "boolean";
                        };
                    };
                };
            };
            readonly statuses: {
                readonly type: "array";
                readonly items: {
                    readonly type: "object";
                    readonly additionalProperties: false;
                    readonly required: readonly ["value", "label"];
                    readonly properties: {
                        readonly 'x-generation': {
                            readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                        };
                        readonly value: {
                            readonly type: "string";
                            readonly minLength: 1;
                        };
                        readonly label: {
                            readonly type: "string";
                            readonly minLength: 1;
                        };
                    };
                };
            };
            readonly rowActions: {
                readonly type: "array";
                readonly minItems: 1;
                readonly items: {
                    readonly type: "object";
                    readonly additionalProperties: false;
                    readonly required: readonly ["id", "outputName"];
                    readonly properties: {
                        readonly 'x-generation': {
                            readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                        };
                        readonly id: {
                            readonly type: "string";
                            readonly pattern: "^[a-zA-Z][a-zA-Z0-9_-]*$";
                        };
                        readonly outputName: {
                            readonly type: "string";
                            readonly minLength: 1;
                        };
                        readonly emphasis: {
                            readonly enum: readonly ["primary", "secondary", "danger"];
                        };
                        readonly allowedStatuses: {
                            readonly type: "array";
                            readonly minItems: 1;
                            readonly items: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                        };
                        readonly requireComment: {
                            readonly type: "boolean";
                        };
                        readonly commentField: {
                            readonly type: "string";
                            readonly pattern: "^[a-zA-Z][a-zA-Z0-9_-]*$";
                        };
                        readonly payload: {
                            readonly type: "object";
                            readonly propertyNames: {
                                readonly type: "string";
                                readonly pattern: "^[a-zA-Z][a-zA-Z0-9_-]*$";
                            };
                            readonly additionalProperties: {
                                readonly type: "object";
                                readonly additionalProperties: false;
                                readonly required: readonly ["path"];
                                readonly properties: {
                                    readonly path: {
                                        readonly anyOf: readonly [{
                                            readonly const: "";
                                        }, {
                                            readonly type: "string";
                                            readonly pattern: "^(?!.*(?:^|\\.)(?:__proto__|prototype|constructor)(?:\\.|$))[a-zA-Z0-9_-]+(\\.[a-zA-Z0-9_-]+)*$";
                                        }];
                                    };
                                };
                            };
                        };
                        readonly pendingLabel: {
                            readonly type: "string";
                            readonly minLength: 1;
                        };
                        readonly successMessage: {
                            readonly type: "string";
                            readonly minLength: 1;
                        };
                        readonly failureMessage: {
                            readonly type: "string";
                            readonly minLength: 1;
                        };
                        readonly confirmation: {
                            readonly type: "object";
                            readonly additionalProperties: false;
                            readonly required: readonly ["heading", "body", "confirmLabel", "cancelLabel"];
                            readonly properties: {
                                readonly 'x-generation': {
                                    readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                };
                                readonly heading: {
                                    readonly type: "string";
                                    readonly minLength: 1;
                                };
                                readonly body: {
                                    readonly type: "string";
                                    readonly minLength: 1;
                                };
                                readonly confirmLabel: {
                                    readonly type: "string";
                                    readonly minLength: 1;
                                };
                                readonly cancelLabel: {
                                    readonly type: "string";
                                    readonly minLength: 1;
                                };
                            };
                        };
                    };
                };
            };
        };
    };
    readonly dataInputs: readonly [{
        readonly name: "items";
        readonly required: true;
    }];
    readonly actionOutputs: readonly [{
        readonly name: "inspect";
    }, {
        readonly name: "approve";
    }, {
        readonly name: "return";
    }, {
        readonly name: "reopen";
    }];
    readonly childrenPolicy: "none";
    readonly deliveryContractId: "@formspec-org/surface-react/ReviewQueue@0.1";
    readonly renderedConfigNodes: readonly [{
        readonly pointerPattern: "";
        readonly kind: "review-queue";
    }, {
        readonly pointerPattern: "/columns/*";
        readonly kind: "review-queue-column";
    }, {
        readonly pointerPattern: "/statuses/*";
        readonly kind: "review-queue-status";
    }, {
        readonly pointerPattern: "/rowActions/*";
        readonly kind: "review-queue-row-action";
    }, {
        readonly pointerPattern: "/rowActions/*/confirmation";
        readonly kind: "review-queue-action-confirmation";
    }, {
        readonly pointerPattern: "/stateViews/*";
        readonly kind: "module-widget-state-view";
    }, {
        readonly pointerPattern: "/stateViews/*/actions/*";
        readonly kind: "module-widget-state-action";
    }];
}, {
    readonly widgetName: "DesignationConfirmation";
    readonly props: {
        readonly type: "object";
        readonly additionalProperties: false;
        readonly required: readonly ["heading", "statement", "acknowledgementLabel"];
        readonly properties: {
            readonly 'x-generation': {
                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
            };
            readonly emptyWhen: {
                readonly type: "object";
                readonly additionalProperties: false;
                readonly required: readonly ["inputName"];
                readonly properties: {
                    readonly inputName: {
                        readonly type: "string";
                        readonly minLength: 1;
                    };
                    readonly path: {
                        readonly anyOf: readonly [{
                            readonly const: "";
                        }, {
                            readonly type: "string";
                            readonly pattern: "^(?!.*(?:^|\\.)(?:__proto__|prototype|constructor)(?:\\.|$))[a-zA-Z0-9_-]+(\\.[a-zA-Z0-9_-]+)*$";
                        }];
                    };
                };
            };
            readonly stateViews: {
                readonly type: "object";
                readonly additionalProperties: false;
                readonly properties: {
                    readonly loading: {
                        readonly type: "object";
                        readonly additionalProperties: false;
                        readonly properties: {
                            readonly actions: {
                                readonly type: "array";
                                readonly items: {
                                    readonly oneOf: readonly [{
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "label"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "retry";
                                            };
                                            readonly label: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }, {
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "outputName"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "output";
                                            };
                                            readonly outputName: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }];
                                };
                            };
                            readonly 'x-generation': {
                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                            };
                            readonly heading: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                            readonly body: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                        };
                    };
                    readonly empty: {
                        readonly type: "object";
                        readonly additionalProperties: false;
                        readonly properties: {
                            readonly actions: {
                                readonly type: "array";
                                readonly items: {
                                    readonly oneOf: readonly [{
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "label"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "retry";
                                            };
                                            readonly label: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }, {
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "outputName"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "output";
                                            };
                                            readonly outputName: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }];
                                };
                            };
                            readonly 'x-generation': {
                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                            };
                            readonly heading: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                            readonly body: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                        };
                    };
                    readonly unavailable: {
                        readonly type: "object";
                        readonly additionalProperties: false;
                        readonly properties: {
                            readonly actions: {
                                readonly type: "array";
                                readonly items: {
                                    readonly oneOf: readonly [{
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "label"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "retry";
                                            };
                                            readonly label: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }, {
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "outputName"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "output";
                                            };
                                            readonly outputName: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }];
                                };
                            };
                            readonly 'x-generation': {
                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                            };
                            readonly heading: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                            readonly body: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                        };
                    };
                    readonly error: {
                        readonly type: "object";
                        readonly additionalProperties: false;
                        readonly properties: {
                            readonly actions: {
                                readonly type: "array";
                                readonly items: {
                                    readonly oneOf: readonly [{
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "label"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "retry";
                                            };
                                            readonly label: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }, {
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "outputName"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "output";
                                            };
                                            readonly outputName: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }];
                                };
                            };
                            readonly 'x-generation': {
                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                            };
                            readonly heading: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                            readonly body: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                        };
                    };
                };
            };
            readonly heading: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly statement: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly acknowledgementLabel: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly confirmOutputName: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly declineOutputName: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly summaryFields: {
                readonly type: "array";
                readonly items: {
                    readonly type: "object";
                    readonly additionalProperties: false;
                    readonly required: readonly ["id", "label", "path"];
                    readonly properties: {
                        readonly 'x-generation': {
                            readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                        };
                        readonly id: {
                            readonly type: "string";
                            readonly pattern: "^[a-zA-Z][a-zA-Z0-9_-]*$";
                        };
                        readonly label: {
                            readonly type: "string";
                            readonly minLength: 1;
                        };
                        readonly path: {
                            readonly type: "string";
                            readonly pattern: "^(?!.*(?:^|\\.)(?:__proto__|prototype|constructor)(?:\\.|$))[a-zA-Z0-9_-]+(\\.[a-zA-Z0-9_-]+)*$";
                        };
                    };
                };
            };
            readonly requireNoteOnDecline: {
                readonly type: "boolean";
            };
            readonly noteLabel: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly unavailableMessage: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly pendingLabel: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly successMessage: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly failureMessage: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly confirmation: {
                readonly type: "object";
                readonly additionalProperties: false;
                readonly required: readonly ["heading", "body", "confirmLabel", "cancelLabel"];
                readonly properties: {
                    readonly 'x-generation': {
                        readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                    };
                    readonly heading: {
                        readonly type: "string";
                        readonly minLength: 1;
                    };
                    readonly body: {
                        readonly type: "string";
                        readonly minLength: 1;
                    };
                    readonly confirmLabel: {
                        readonly type: "string";
                        readonly minLength: 1;
                    };
                    readonly cancelLabel: {
                        readonly type: "string";
                        readonly minLength: 1;
                    };
                };
            };
        };
    };
    readonly dataInputs: readonly [{
        readonly name: "designation";
        readonly required: true;
    }, {
        readonly name: "actor";
        readonly required: true;
    }];
    readonly actionOutputs: readonly [{
        readonly name: "confirm";
    }, {
        readonly name: "decline";
    }];
    readonly childrenPolicy: "none";
    readonly deliveryContractId: "@formspec-org/surface-react/DesignationConfirmation@0.1";
    readonly renderedConfigNodes: readonly [{
        readonly pointerPattern: "";
        readonly kind: "designation-confirmation";
    }, {
        readonly pointerPattern: "/summaryFields/*";
        readonly kind: "designation-confirmation-field";
    }, {
        readonly pointerPattern: "/confirmation";
        readonly kind: "designation-confirmation-dialog";
    }, {
        readonly pointerPattern: "/stateViews/*";
        readonly kind: "module-widget-state-view";
    }, {
        readonly pointerPattern: "/stateViews/*/actions/*";
        readonly kind: "module-widget-state-action";
    }];
}, {
    readonly widgetName: "EntityClosureGuard";
    readonly props: {
        readonly type: "object";
        readonly additionalProperties: false;
        readonly required: readonly ["heading", "referencedGuardMessage", "closedOnLabel", "closeConfirmation"];
        readonly properties: {
            readonly 'x-generation': {
                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
            };
            readonly emptyWhen: {
                readonly type: "object";
                readonly additionalProperties: false;
                readonly required: readonly ["inputName"];
                readonly properties: {
                    readonly inputName: {
                        readonly type: "string";
                        readonly minLength: 1;
                    };
                    readonly path: {
                        readonly anyOf: readonly [{
                            readonly const: "";
                        }, {
                            readonly type: "string";
                            readonly pattern: "^(?!.*(?:^|\\.)(?:__proto__|prototype|constructor)(?:\\.|$))[a-zA-Z0-9_-]+(\\.[a-zA-Z0-9_-]+)*$";
                        }];
                    };
                };
            };
            readonly stateViews: {
                readonly type: "object";
                readonly additionalProperties: false;
                readonly properties: {
                    readonly loading: {
                        readonly type: "object";
                        readonly additionalProperties: false;
                        readonly properties: {
                            readonly actions: {
                                readonly type: "array";
                                readonly items: {
                                    readonly oneOf: readonly [{
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "label"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "retry";
                                            };
                                            readonly label: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }, {
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "outputName"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "output";
                                            };
                                            readonly outputName: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }];
                                };
                            };
                            readonly 'x-generation': {
                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                            };
                            readonly heading: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                            readonly body: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                        };
                    };
                    readonly empty: {
                        readonly type: "object";
                        readonly additionalProperties: false;
                        readonly properties: {
                            readonly actions: {
                                readonly type: "array";
                                readonly items: {
                                    readonly oneOf: readonly [{
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "label"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "retry";
                                            };
                                            readonly label: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }, {
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "outputName"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "output";
                                            };
                                            readonly outputName: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }];
                                };
                            };
                            readonly 'x-generation': {
                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                            };
                            readonly heading: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                            readonly body: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                        };
                    };
                    readonly unavailable: {
                        readonly type: "object";
                        readonly additionalProperties: false;
                        readonly properties: {
                            readonly actions: {
                                readonly type: "array";
                                readonly items: {
                                    readonly oneOf: readonly [{
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "label"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "retry";
                                            };
                                            readonly label: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }, {
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "outputName"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "output";
                                            };
                                            readonly outputName: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }];
                                };
                            };
                            readonly 'x-generation': {
                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                            };
                            readonly heading: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                            readonly body: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                        };
                    };
                    readonly error: {
                        readonly type: "object";
                        readonly additionalProperties: false;
                        readonly properties: {
                            readonly actions: {
                                readonly type: "array";
                                readonly items: {
                                    readonly oneOf: readonly [{
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "label"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "retry";
                                            };
                                            readonly label: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }, {
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "outputName"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "output";
                                            };
                                            readonly outputName: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }];
                                };
                            };
                            readonly 'x-generation': {
                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                            };
                            readonly heading: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                            readonly body: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                        };
                    };
                };
            };
            readonly heading: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly referencedGuardMessage: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly closedOnLabel: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly reasonLabel: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly requireReason: {
                readonly type: "boolean";
            };
            readonly alreadyClosedMessage: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly unavailableMessage: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly closeConfirmation: {
                readonly type: "object";
                readonly additionalProperties: false;
                readonly required: readonly ["heading", "body", "confirmLabel", "cancelLabel"];
                readonly properties: {
                    readonly 'x-generation': {
                        readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                    };
                    readonly heading: {
                        readonly type: "string";
                        readonly minLength: 1;
                    };
                    readonly body: {
                        readonly type: "string";
                        readonly minLength: 1;
                    };
                    readonly confirmLabel: {
                        readonly type: "string";
                        readonly minLength: 1;
                    };
                    readonly cancelLabel: {
                        readonly type: "string";
                        readonly minLength: 1;
                    };
                };
            };
            readonly removeConfirmation: {
                readonly type: "object";
                readonly additionalProperties: false;
                readonly required: readonly ["heading", "body", "confirmLabel", "cancelLabel"];
                readonly properties: {
                    readonly 'x-generation': {
                        readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                    };
                    readonly heading: {
                        readonly type: "string";
                        readonly minLength: 1;
                    };
                    readonly body: {
                        readonly type: "string";
                        readonly minLength: 1;
                    };
                    readonly confirmLabel: {
                        readonly type: "string";
                        readonly minLength: 1;
                    };
                    readonly cancelLabel: {
                        readonly type: "string";
                        readonly minLength: 1;
                    };
                };
            };
            readonly pendingLabel: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly successMessage: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly failureMessage: {
                readonly type: "string";
                readonly minLength: 1;
            };
        };
    };
    readonly dataInputs: readonly [{
        readonly name: "entity";
        readonly required: true;
    }];
    readonly actionOutputs: readonly [{
        readonly name: "close";
    }, {
        readonly name: "remove";
    }];
    readonly childrenPolicy: "none";
    readonly deliveryContractId: "@formspec-org/surface-react/EntityClosureGuard@0.1";
    readonly renderedConfigNodes: readonly [{
        readonly pointerPattern: "";
        readonly kind: "entity-closure-guard";
    }, {
        readonly pointerPattern: "/closeConfirmation";
        readonly kind: "entity-closure-close-confirmation";
    }, {
        readonly pointerPattern: "/removeConfirmation";
        readonly kind: "entity-closure-remove-confirmation";
    }, {
        readonly pointerPattern: "/stateViews/*";
        readonly kind: "module-widget-state-view";
    }, {
        readonly pointerPattern: "/stateViews/*/actions/*";
        readonly kind: "module-widget-state-action";
    }];
}, {
    readonly widgetName: "AuthorizedExport";
    readonly props: {
        readonly type: "object";
        readonly additionalProperties: false;
        readonly required: readonly ["heading", "formatLabel", "unauthorizedMessage", "formats"];
        readonly properties: {
            readonly 'x-generation': {
                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
            };
            readonly emptyWhen: {
                readonly type: "object";
                readonly additionalProperties: false;
                readonly required: readonly ["inputName"];
                readonly properties: {
                    readonly inputName: {
                        readonly type: "string";
                        readonly minLength: 1;
                    };
                    readonly path: {
                        readonly anyOf: readonly [{
                            readonly const: "";
                        }, {
                            readonly type: "string";
                            readonly pattern: "^(?!.*(?:^|\\.)(?:__proto__|prototype|constructor)(?:\\.|$))[a-zA-Z0-9_-]+(\\.[a-zA-Z0-9_-]+)*$";
                        }];
                    };
                };
            };
            readonly stateViews: {
                readonly type: "object";
                readonly additionalProperties: false;
                readonly properties: {
                    readonly loading: {
                        readonly type: "object";
                        readonly additionalProperties: false;
                        readonly properties: {
                            readonly actions: {
                                readonly type: "array";
                                readonly items: {
                                    readonly oneOf: readonly [{
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "label"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "retry";
                                            };
                                            readonly label: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }, {
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "outputName"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "output";
                                            };
                                            readonly outputName: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }];
                                };
                            };
                            readonly 'x-generation': {
                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                            };
                            readonly heading: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                            readonly body: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                        };
                    };
                    readonly empty: {
                        readonly type: "object";
                        readonly additionalProperties: false;
                        readonly properties: {
                            readonly actions: {
                                readonly type: "array";
                                readonly items: {
                                    readonly oneOf: readonly [{
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "label"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "retry";
                                            };
                                            readonly label: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }, {
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "outputName"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "output";
                                            };
                                            readonly outputName: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }];
                                };
                            };
                            readonly 'x-generation': {
                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                            };
                            readonly heading: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                            readonly body: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                        };
                    };
                    readonly unavailable: {
                        readonly type: "object";
                        readonly additionalProperties: false;
                        readonly properties: {
                            readonly actions: {
                                readonly type: "array";
                                readonly items: {
                                    readonly oneOf: readonly [{
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "label"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "retry";
                                            };
                                            readonly label: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }, {
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "outputName"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "output";
                                            };
                                            readonly outputName: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }];
                                };
                            };
                            readonly 'x-generation': {
                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                            };
                            readonly heading: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                            readonly body: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                        };
                    };
                    readonly error: {
                        readonly type: "object";
                        readonly additionalProperties: false;
                        readonly properties: {
                            readonly actions: {
                                readonly type: "array";
                                readonly items: {
                                    readonly oneOf: readonly [{
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "label"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "retry";
                                            };
                                            readonly label: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }, {
                                        readonly type: "object";
                                        readonly additionalProperties: false;
                                        readonly required: readonly ["kind", "outputName"];
                                        readonly properties: {
                                            readonly 'x-generation': {
                                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                                            };
                                            readonly kind: {
                                                readonly const: "output";
                                            };
                                            readonly outputName: {
                                                readonly type: "string";
                                                readonly minLength: 1;
                                            };
                                            readonly emphasis: {
                                                readonly enum: readonly ["primary", "secondary", "danger"];
                                            };
                                        };
                                    }];
                                };
                            };
                            readonly 'x-generation': {
                                readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                            };
                            readonly heading: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                            readonly body: {
                                readonly type: "string";
                                readonly minLength: 1;
                            };
                        };
                    };
                };
            };
            readonly heading: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly description: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly formatLabel: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly unauthorizedMessage: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly emptyMessage: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly downloadLabel: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly formats: {
                readonly type: "array";
                readonly minItems: 1;
                readonly items: {
                    readonly type: "object";
                    readonly additionalProperties: false;
                    readonly required: readonly ["id", "label"];
                    readonly properties: {
                        readonly 'x-generation': {
                            readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                        };
                        readonly id: {
                            readonly type: "string";
                            readonly pattern: "^[a-zA-Z][a-zA-Z0-9_-]*$";
                        };
                        readonly label: {
                            readonly type: "string";
                            readonly minLength: 1;
                        };
                        readonly mediaType: {
                            readonly type: "string";
                            readonly minLength: 1;
                        };
                    };
                };
            };
            readonly confirmation: {
                readonly type: "object";
                readonly additionalProperties: false;
                readonly required: readonly ["heading", "body", "confirmLabel", "cancelLabel"];
                readonly properties: {
                    readonly 'x-generation': {
                        readonly $ref: "https://formspec.org/schemas/common/1.0#/$defs/Generation";
                    };
                    readonly heading: {
                        readonly type: "string";
                        readonly minLength: 1;
                    };
                    readonly body: {
                        readonly type: "string";
                        readonly minLength: 1;
                    };
                    readonly confirmLabel: {
                        readonly type: "string";
                        readonly minLength: 1;
                    };
                    readonly cancelLabel: {
                        readonly type: "string";
                        readonly minLength: 1;
                    };
                };
            };
            readonly pendingLabel: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly successMessage: {
                readonly type: "string";
                readonly minLength: 1;
            };
            readonly failureMessage: {
                readonly type: "string";
                readonly minLength: 1;
            };
        };
    };
    readonly dataInputs: readonly [{
        readonly name: "exportScope";
        readonly required: true;
    }];
    readonly actionOutputs: readonly [{
        readonly name: "export";
    }];
    readonly childrenPolicy: "none";
    readonly deliveryContractId: "@formspec-org/surface-react/AuthorizedExport@0.1";
    readonly renderedConfigNodes: readonly [{
        readonly pointerPattern: "";
        readonly kind: "authorized-export";
    }, {
        readonly pointerPattern: "/formats/*";
        readonly kind: "authorized-export-format";
    }, {
        readonly pointerPattern: "/confirmation";
        readonly kind: "authorized-export-confirmation";
    }, {
        readonly pointerPattern: "/stateViews/*";
        readonly kind: "module-widget-state-view";
    }, {
        readonly pointerPattern: "/stateViews/*/actions/*";
        readonly kind: "module-widget-state-action";
    }];
}];
