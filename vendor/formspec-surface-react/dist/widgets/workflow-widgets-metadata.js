const text = { type: 'string', minLength: 1 };
const id = { type: 'string', pattern: '^[a-zA-Z][a-zA-Z0-9_-]*$' };
const safePath = {
    type: 'string',
    pattern: '^(?!.*(?:^|\\.)(?:__proto__|prototype|constructor)(?:\\.|$))[a-zA-Z0-9_-]+(\\.[a-zA-Z0-9_-]+)*$',
};
const selectorPath = { anyOf: [{ const: '' }, safePath] };
const generation = { $ref: 'https://formspec.org/schemas/common/1.0#/$defs/Generation' };
const generated = { 'x-generation': generation };
const emphasis = { enum: ['primary', 'secondary', 'danger'] };
const confirmationSchema = {
    type: 'object',
    additionalProperties: false,
    required: ['heading', 'body', 'confirmLabel', 'cancelLabel'],
    properties: {
        heading: text,
        body: text,
        confirmLabel: text,
        cancelLabel: text,
        ...generated,
    },
};
const payloadSchema = {
    type: 'object',
    propertyNames: id,
    additionalProperties: {
        type: 'object',
        additionalProperties: false,
        required: ['path'],
        properties: { path: selectorPath },
    },
};
const stateViewAction = {
    oneOf: [
        {
            type: 'object',
            additionalProperties: false,
            required: ['kind', 'label'],
            properties: { kind: { const: 'retry' }, label: text, emphasis, ...generated },
        },
        {
            type: 'object',
            additionalProperties: false,
            required: ['kind', 'outputName'],
            properties: { kind: { const: 'output' }, outputName: text, emphasis, ...generated },
        },
    ],
};
const stateView = {
    type: 'object',
    additionalProperties: false,
    properties: {
        heading: text,
        body: text,
        ...generated,
        actions: { type: 'array', items: stateViewAction },
    },
};
const sharedStateProperties = {
    emptyWhen: {
        type: 'object',
        additionalProperties: false,
        required: ['inputName'],
        properties: { inputName: text, path: selectorPath },
    },
    stateViews: {
        type: 'object',
        additionalProperties: false,
        properties: {
            loading: stateView,
            empty: stateView,
            unavailable: stateView,
            error: stateView,
        },
    },
};
const STATE_VIEW_RENDERED_NODES = [
    { pointerPattern: '/stateViews/*', kind: 'module-widget-state-view' },
    { pointerPattern: '/stateViews/*/actions/*', kind: 'module-widget-state-action' },
];
export const REVIEW_QUEUE_DELIVERY_CONTRACT_ID = '@formspec-org/surface-react/ReviewQueue@0.1';
export const DESIGNATION_CONFIRMATION_DELIVERY_CONTRACT_ID = '@formspec-org/surface-react/DesignationConfirmation@0.1';
export const ENTITY_CLOSURE_GUARD_DELIVERY_CONTRACT_ID = '@formspec-org/surface-react/EntityClosureGuard@0.1';
export const AUTHORIZED_EXPORT_DELIVERY_CONTRACT_ID = '@formspec-org/surface-react/AuthorizedExport@0.1';
export const REVIEW_QUEUE_RENDERED_CONFIG_NODES = [
    { pointerPattern: '', kind: 'review-queue' },
    { pointerPattern: '/columns/*', kind: 'review-queue-column' },
    { pointerPattern: '/statuses/*', kind: 'review-queue-status' },
    { pointerPattern: '/rowActions/*', kind: 'review-queue-row-action' },
    { pointerPattern: '/rowActions/*/confirmation', kind: 'review-queue-action-confirmation' },
    ...STATE_VIEW_RENDERED_NODES,
];
export const DESIGNATION_CONFIRMATION_RENDERED_CONFIG_NODES = [
    { pointerPattern: '', kind: 'designation-confirmation' },
    { pointerPattern: '/summaryFields/*', kind: 'designation-confirmation-field' },
    { pointerPattern: '/confirmation', kind: 'designation-confirmation-dialog' },
    ...STATE_VIEW_RENDERED_NODES,
];
export const ENTITY_CLOSURE_GUARD_RENDERED_CONFIG_NODES = [
    { pointerPattern: '', kind: 'entity-closure-guard' },
    { pointerPattern: '/closeConfirmation', kind: 'entity-closure-close-confirmation' },
    { pointerPattern: '/removeConfirmation', kind: 'entity-closure-remove-confirmation' },
    ...STATE_VIEW_RENDERED_NODES,
];
export const AUTHORIZED_EXPORT_RENDERED_CONFIG_NODES = [
    { pointerPattern: '', kind: 'authorized-export' },
    { pointerPattern: '/formats/*', kind: 'authorized-export-format' },
    { pointerPattern: '/confirmation', kind: 'authorized-export-confirmation' },
    ...STATE_VIEW_RENDERED_NODES,
];
export const REVIEW_QUEUE_CONFIG_SCHEMA = {
    type: 'object',
    additionalProperties: false,
    required: ['columns', 'rowActions'],
    properties: {
        heading: text,
        caption: text,
        emptyMessage: text,
        filterLabel: text,
        allStatusesLabel: text,
        commentLabel: text,
        commentPlaceholder: text,
        rowKey: safePath,
        rowHeaderKey: safePath,
        statusKey: safePath,
        columns: {
            type: 'array',
            minItems: 1,
            items: {
                type: 'object',
                additionalProperties: false,
                required: ['id', 'key', 'label'],
                properties: {
                    id,
                    key: safePath,
                    label: text,
                    numeric: { type: 'boolean' },
                    ...generated,
                },
            },
        },
        statuses: {
            type: 'array',
            items: {
                type: 'object',
                additionalProperties: false,
                required: ['value', 'label'],
                properties: {
                    value: text,
                    label: text,
                    ...generated,
                },
            },
        },
        rowActions: {
            type: 'array',
            minItems: 1,
            items: {
                type: 'object',
                additionalProperties: false,
                required: ['id', 'outputName'],
                properties: {
                    id,
                    outputName: text,
                    emphasis,
                    allowedStatuses: { type: 'array', minItems: 1, items: text },
                    requireComment: { type: 'boolean' },
                    commentField: id,
                    payload: payloadSchema,
                    pendingLabel: text,
                    successMessage: text,
                    failureMessage: text,
                    confirmation: confirmationSchema,
                    ...generated,
                },
            },
        },
        ...sharedStateProperties,
        ...generated,
    },
};
export const DESIGNATION_CONFIRMATION_CONFIG_SCHEMA = {
    type: 'object',
    additionalProperties: false,
    required: ['heading', 'statement', 'acknowledgementLabel'],
    properties: {
        heading: text,
        statement: text,
        acknowledgementLabel: text,
        confirmOutputName: text,
        declineOutputName: text,
        summaryFields: {
            type: 'array',
            items: {
                type: 'object',
                additionalProperties: false,
                required: ['id', 'label', 'path'],
                properties: {
                    id,
                    label: text,
                    path: safePath,
                    ...generated,
                },
            },
        },
        requireNoteOnDecline: { type: 'boolean' },
        noteLabel: text,
        unavailableMessage: text,
        pendingLabel: text,
        successMessage: text,
        failureMessage: text,
        confirmation: confirmationSchema,
        ...sharedStateProperties,
        ...generated,
    },
};
export const ENTITY_CLOSURE_GUARD_CONFIG_SCHEMA = {
    type: 'object',
    additionalProperties: false,
    required: ['heading', 'referencedGuardMessage', 'closedOnLabel', 'closeConfirmation'],
    properties: {
        heading: text,
        referencedGuardMessage: text,
        closedOnLabel: text,
        reasonLabel: text,
        requireReason: { type: 'boolean' },
        alreadyClosedMessage: text,
        unavailableMessage: text,
        closeConfirmation: confirmationSchema,
        removeConfirmation: confirmationSchema,
        pendingLabel: text,
        successMessage: text,
        failureMessage: text,
        ...sharedStateProperties,
        ...generated,
    },
};
export const AUTHORIZED_EXPORT_CONFIG_SCHEMA = {
    type: 'object',
    additionalProperties: false,
    required: ['heading', 'formatLabel', 'unauthorizedMessage', 'formats'],
    properties: {
        heading: text,
        description: text,
        formatLabel: text,
        unauthorizedMessage: text,
        emptyMessage: text,
        downloadLabel: text,
        formats: {
            type: 'array',
            minItems: 1,
            items: {
                type: 'object',
                additionalProperties: false,
                required: ['id', 'label'],
                properties: {
                    id,
                    label: text,
                    mediaType: text,
                    ...generated,
                },
            },
        },
        confirmation: confirmationSchema,
        pendingLabel: text,
        successMessage: text,
        failureMessage: text,
        ...sharedStateProperties,
        ...generated,
    },
};
export const REVIEW_QUEUE_WIDGET_SHAPE = {
    widgetName: 'ReviewQueue',
    props: REVIEW_QUEUE_CONFIG_SCHEMA,
    dataInputs: [{ name: 'items', required: true }],
    actionOutputs: [
        { name: 'inspect' },
        { name: 'approve' },
        { name: 'return' },
        { name: 'reopen' },
    ],
    childrenPolicy: 'none',
    deliveryContractId: REVIEW_QUEUE_DELIVERY_CONTRACT_ID,
    renderedConfigNodes: REVIEW_QUEUE_RENDERED_CONFIG_NODES,
};
export const DESIGNATION_CONFIRMATION_WIDGET_SHAPE = {
    widgetName: 'DesignationConfirmation',
    props: DESIGNATION_CONFIRMATION_CONFIG_SCHEMA,
    dataInputs: [
        { name: 'designation', required: true },
        { name: 'actor', required: true },
    ],
    actionOutputs: [
        { name: 'confirm' },
        { name: 'decline' },
    ],
    childrenPolicy: 'none',
    deliveryContractId: DESIGNATION_CONFIRMATION_DELIVERY_CONTRACT_ID,
    renderedConfigNodes: DESIGNATION_CONFIRMATION_RENDERED_CONFIG_NODES,
};
export const ENTITY_CLOSURE_GUARD_WIDGET_SHAPE = {
    widgetName: 'EntityClosureGuard',
    props: ENTITY_CLOSURE_GUARD_CONFIG_SCHEMA,
    dataInputs: [{ name: 'entity', required: true }],
    actionOutputs: [
        { name: 'close' },
        { name: 'remove' },
    ],
    childrenPolicy: 'none',
    deliveryContractId: ENTITY_CLOSURE_GUARD_DELIVERY_CONTRACT_ID,
    renderedConfigNodes: ENTITY_CLOSURE_GUARD_RENDERED_CONFIG_NODES,
};
export const AUTHORIZED_EXPORT_WIDGET_SHAPE = {
    widgetName: 'AuthorizedExport',
    props: AUTHORIZED_EXPORT_CONFIG_SCHEMA,
    dataInputs: [{ name: 'exportScope', required: true }],
    actionOutputs: [{ name: 'export' }],
    childrenPolicy: 'none',
    deliveryContractId: AUTHORIZED_EXPORT_DELIVERY_CONTRACT_ID,
    renderedConfigNodes: AUTHORIZED_EXPORT_RENDERED_CONFIG_NODES,
};
export const WORKFLOW_WIDGET_SHAPES = [
    REVIEW_QUEUE_WIDGET_SHAPE,
    DESIGNATION_CONFIRMATION_WIDGET_SHAPE,
    ENTITY_CLOSURE_GUARD_WIDGET_SHAPE,
    AUTHORIZED_EXPORT_WIDGET_SHAPE,
];
