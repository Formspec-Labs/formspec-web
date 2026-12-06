/** @filedesc FormspecProvider — React context wrapping a FormEngine + optional layout plan. */
import React from 'react';
import type { ActionRefFinding, ActionResolution, FormEngineOptions, IFormEngine, IssuerFetcher, IssuerSource, ReadonlyEngineSignal, ResponseAction, ResponseActionEffectDispatchContext, ResponseActionEffectOutcome, ResponseActionIdempotencyKeyContext, ResponseActionInvocationPorts, ResponseActionInvocationContext, ResponseActionInvocationResult, ResponseActionPreconditionResult, ResponseActionsDocumentInput } from '@formspec-org/engine/render';
import type { EffectRequest, FormResponse, Precondition, ThemeDocument as SchemaThemeDocument, ValidationReport } from '@formspec-org/types';
import type { ComponentGraphProjectionContext, LayoutHostEvidence, LayoutNode, ThemeDocument as LayoutThemeDocument } from '@formspec-org/layout';
import { admitFieldHelpUri } from '@formspec-org/layout';
import type { ComponentMap } from './component-map';
import type { SemanticControlScope, SemanticResponseBinding } from './semantic-controls';
import type { WorkspacePage } from '@formspec-org/layout';
import { type ExplanationState } from './explanation-state';
import type { SubmitEvaluationSnapshot } from '@formspec-org/engine/render';
export type ResponseActionsDocument = ResponseActionsDocumentInput;
export type { ActionRefFinding, ActionResolution, ResponseAction, ResponseActionInvocationResult, };
export interface ResponseActionInvokerInput<TDetail = SubmitResult> {
    document: ResponseActionsDocument | null | undefined;
    actionRef: string;
    nodeId?: string;
    ports: ResponseActionInvocationPorts<TDetail>;
    invocationContext?: ResponseActionInvocationContext;
}
export type ResponseActionInvokerResult<TDetail = SubmitResult> = ResponseActionInvocationResult<TDetail> | {
    invocation: ResponseActionInvocationResult<TDetail>;
};
export type ResponseActionInvoker<TDetail = SubmitResult> = (input: ResponseActionInvokerInput<TDetail>) => ResponseActionInvokerResult<TDetail> | Promise<ResponseActionInvokerResult<TDetail>>;
export interface FormspecActionResultMeta {
    nodeId: string;
}
export interface SubmitResult {
    response: FormResponse;
    validationReport: ValidationReport | null;
    /** Receipt and label for a completed local preview filing. */
    previewFiling?: {
        receiptRef: string;
        label: string;
    };
}
/** Human-facing help resolved from manifested References sidecars. */
export interface FormspecHumanReference {
    id?: string;
    title: string;
    description?: string;
    content?: string;
    uri?: string;
    type?: string;
    /** Direct current Need anchors on this exact rendered reference. */
    needAnchors: readonly string[];
}
export type FormspecFieldHelpResolver = (path: string) => readonly FormspecHumanReference[];
/**
 * Host policy for turning a References URI into a browser destination.
 *
 * Returning `undefined` keeps the human-readable reference but renders its
 * title as text. A host may translate a non-browser scheme into a trusted
 * internal route; the default admits only HTTPS and same-app relative URIs.
 */
export type FormspecFieldHelpUriAdmission = (uri: string) => string | undefined;
/**
 * Fail-closed browser policy for human Reference links — the shared rule, so React and the webcomponent admit
 * exactly the same URIs (`admitFieldHelpUri` in `@formspec-org/layout`).
 */
export declare const admitDefaultFieldHelpUri: typeof admitFieldHelpUri;
export interface FormspecContextValue {
    engine: IFormEngine;
    layoutPlan: LayoutNode | null;
    components: ComponentMap;
    /** Theme document from the provider (used for container token emission). */
    themeDocument?: LayoutThemeDocument;
    /** Whether this tree owns theme-token emission. */
    emitThemeTokens: boolean;
    /** Component document from the provider (used for container token emission). */
    componentDocument?: any;
    /** Host-supplied Component graph projection context. Projection-only; no runtime authority. */
    componentGraph?: ComponentGraphProjectionContext | null;
    /** Host-supplied UI Graph Policy validation evidence. Projection-only; no runtime authority. */
    hostEvidence?: LayoutHostEvidence | null;
    /** Response Actions document used by ActionButton actionRef resolution. */
    responseActionsDocument?: ResponseActionsDocument | null;
    /** Callback invoked on form submission. Absent means no built-in submit button. */
    onSubmit?: (result: SubmitResult) => void;
    /** Callback invoked for every declared hostEvent effect. */
    onHostEvent?: (eventName: string, detail: unknown, action: ResponseAction) => void;
    /** Callback invoked when ActionButton actionRef resolution produces a finding. */
    onActionFinding?: (finding: ActionRefFinding) => void;
    /** Callback invoked after every ActionButton or background autosave invocation terminal. */
    onActionResult?: (result: ResponseActionInvocationResult<SubmitResult>) => void;
    /** Callback invoked only when an interactive ActionButton control finishes an invocation. */
    onControlActionResult?: (result: ResponseActionInvocationResult<SubmitResult>, meta: FormspecActionResultMeta) => void;
    /** Optional host-owned invoker that can wrap the engine executor with durable runtime plumbing. */
    responseActionInvoker?: ResponseActionInvoker<SubmitResult> | null;
    /** Host precondition evaluator for Response Actions that declare FEL preconditions. */
    evaluateActionPrecondition?: (precondition: Precondition, action: ResponseAction) => ResponseActionPreconditionResult;
    /** Effect-time FEL evaluator; receives an immutable invocation snapshot. */
    evaluateActionEffectExpression?: ResponseActionInvocationPorts<SubmitResult>['evaluateEffectExpression'];
    /** Host durable-effect adapter for non-hostEvent Response Action effects. */
    dispatchActionEffect?: (effect: EffectRequest, result: SubmitResult, action: ResponseAction, context: ResponseActionEffectDispatchContext) => ResponseActionEffectOutcome | void;
    /** Host idempotency-key resolver for durable Response Action effects. */
    resolveActionIdempotencyKey?: (effect: EffectRequest, action: ResponseAction, context: ResponseActionIdempotencyKeyContext) => string;
    /** Resolve an ActionButton actionRef against the loaded Response Actions document. */
    resolveActionRef: (actionRef: string, nodeId?: string) => ActionResolution;
    /** Exact runtime identity used only by the public semantic-control seam. */
    semanticControlScope?: SemanticControlScope;
    currentSemanticResponseBinding: () => SemanticResponseBinding | null;
    advanceSemanticResponseRevision: () => SemanticResponseBinding | null;
    /** Mark a field as touched (e.g., on blur). */
    touchField: (path: string) => void;
    /** Touch every field in the definition (e.g., before submit to reveal all errors). */
    touchAllFields: () => void;
    /** Signal that increments when touched set changes — subscribe for reactivity. */
    touchedVersion: ReadonlyEngineSignal<number>;
    /** Check if a field has been touched. Read touchedVersion.value first for reactivity. */
    isTouched: (path: string) => boolean;
    /** The latest submit through this provider's form — null before the first. A `submit`-sourced ValidationSummary reads it. */
    latestSubmit: ReadonlyEngineSignal<SubmitResult | null>;
    /**
     * @internal The engine's paused Submit evaluation (`evaluated` + `explanations`), read once typing pauses
     * and at once for an answer or a Submit, so the Findings margin and warning controls share one Submit pass.
     */
    submitEvaluation?: ReadonlyEngineSignal<SubmitEvaluationSnapshot | null>;
    /**
     * @internal The engine's explanation state, read once typing pauses and at once for an answer or a Submit,
     * so the warning controls and the Findings margin share one Submit evaluation. Null when nothing asks for one.
     */
    explanationState: ReadonlyEngineSignal<ExplanationState | null>;
    /** Record a submit's result, so `latestSubmit` follows it. The submit port calls this. */
    recordSubmit: (result: SubmitResult) => void;
    /** Registry entries for extension resolution. */
    registryEntries: Map<string, any>;
    /** Human References for a field path. Agent-only context never enters this seam. */
    resolveFieldHelp?: FormspecFieldHelpResolver;
    /** Admit or translate a human Reference URI before it reaches an anchor. */
    admitFieldHelpUri: FormspecFieldHelpUriAdmission;
    /** Localizable disclosure label for resolved field help. */
    fieldHelpLabel: string;
    /** Effective formPresentation (definition merged with component document). */
    formPresentation?: Record<string, unknown>;
    /** @internal Shared workspace pages and the optional navigation host. */
    workspacePages?: WorkspacePage[];
    workspaceNavigation?: WorkspaceNavigationProps;
    /** Synchronize the `show-validation-summary` attribute from `.formspec-container`. */
    setShowValidationSummaryAttr?: (show: boolean) => void;
    /** Register a paged-layout field jump handler (Wizard / Workspace) for root panels. */
    registerFieldJump?: (handler: ((path: string, options?: {
        notifyRoute?: boolean;
    }) => boolean) | null) => void;
    /** Jump to a field across Wizard steps or Workspace sections if a paged layout is active. */
    jumpToField?: (path: string, options?: {
        notifyRoute?: boolean;
    }) => boolean;
}
/** @internal The provider's value, or `null` outside one — read it through {@link useFormspecContext}. */
export declare const FormspecContext: React.Context<FormspecContextValue | null>;
export interface WorkspaceNavigationProps {
    /** A supplied value (including undefined) makes the host own section selection. */
    activeSection?: string | undefined;
    /** Optional resolved field path requested by route navigation (e.g. from respondent review). */
    focusField?: string | undefined;
    onActiveSectionChange?: ((section: string) => void) | undefined;
    /** Suppress section focus while another form owns the host's active location. */
    sectionNavigationActive?: boolean | undefined;
    /** Format a link for normal browser behavior such as opening a new tab. */
    hrefForSection?: ((section: string) => string | undefined) | undefined;
    /**
     * Address the control that accepts an owed group acknowledgement (Core §5.3.1), such as a draft review
     * route; `navigate` follows a plain click the way the host's own links do. Absent, the Findings row is text.
     */
    acknowledgementLink?: ((code: string) => {
        href: string;
        navigate?: () => void;
    } | undefined) | undefined;
    /** Let a host compose the page title. An undefined title clears the current section. */
    onSectionTitleChange?: ((title: string | undefined) => void) | undefined;
    /** Opt in to prefixing the document title with the active section when no title callback is supplied. */
    updateDocumentTitle?: boolean | undefined;
}
export interface FormspecProviderProps extends WorkspaceNavigationProps {
    /** Pre-built FormEngine instance. Mutually exclusive with `definition`. */
    engine?: IFormEngine;
    /** Raw definition JSON. Will create a FormEngine internally. */
    definition?: any;
    /** Component document for layout planning. */
    componentDocument?: any;
    /** Host-supplied Component graph projection context for inert renderer metadata. */
    componentGraph?: ComponentGraphProjectionContext | null;
    /** Host-supplied UI Graph Policy validation evidence for inert renderer metadata. */
    hostEvidence?: LayoutHostEvidence | null;
    /** Theme document for presentation cascade. */
    themeDocument?: SchemaThemeDocument;
    /**
     * Emit theme tokens on provider and form-container elements. Default true.
     * Set false when an owning shell already emitted the effective token map.
     */
    emitThemeTokens?: boolean;
    /** Response Actions document for ActionButton actionRef resolution. */
    responseActionsDocument?: ResponseActionsDocument | null;
    /**
     * Exact artifact, render, and Response identity for renderer-owned
     * semantic controls. Omit for ordinary human-only rendering.
     */
    semanticControlScope?: SemanticControlScope;
    /** Response `data` hydrated at engine construction (host rows win over seedFrom). */
    initialData?: Record<string, any>;
    /** Registry entries for extension field validation. */
    registryEntries?: any[];
    /** Custom FEL extension functions keyed by function name (Core §3.12). */
    extensionFunctions?: FormEngineOptions['extensionFunctions'];
    /** Custom host extension constraint evaluators keyed by extension name (Core §8.1). */
    extensionConstraints?: FormEngineOptions['extensionConstraints'];
    /** Human References resolver for the active Definition. */
    resolveFieldHelp?: FormspecFieldHelpResolver;
    /** Host URI policy. Defaults to HTTPS and same-app relative destinations. */
    admitFieldHelpUri?: FormspecFieldHelpUriAdmission;
    /** Localizable disclosure label for resolved field help. */
    fieldHelpLabel?: string;
    /** Runtime context for FEL today(), locale formatting, etc. */
    runtimeContext?: any;
    /** Optional fetcher for remote Issuer documents. */
    issuerFetcher?: IssuerFetcher;
    /** Host-supplied Issuer override. */
    issuerOverride?: IssuerSource;
    /** Component map overrides. */
    components?: ComponentMap;
    /** Callback for form submission. If provided, a submit button is rendered. */
    onSubmit?: (result: SubmitResult) => void;
    /**
     * Open the form with a validation summary — the latest submit's findings, each a link to its field —
     * when the documents place none. Off by default: a Component document decides where a summary goes.
     */
    showValidationSummary?: boolean;
    /** The embedding draft writer announces Save Draft and autosave outcomes. */
    draftSaveFeedback?: 'external' | undefined;
    /** The embedding host (e.g., Surface shell) owns and announces Submit action outcomes. */
    submitFeedback?: 'external' | undefined;
    /** Callback invoked for every declared hostEvent effect. */
    onHostEvent?: (eventName: string, detail: unknown, action: ResponseAction) => void;
    /** Callback for ActionButton actionRef resolution findings. */
    onActionFinding?: (finding: ActionRefFinding) => void;
    /** Callback invoked after every ActionButton or background autosave invocation terminal. */
    onActionResult?: (result: ResponseActionInvocationResult<SubmitResult>) => void;
    /** Callback invoked only when an interactive ActionButton control finishes an invocation. */
    onControlActionResult?: (result: ResponseActionInvocationResult<SubmitResult>, meta: FormspecActionResultMeta) => void;
    /** Optional host-owned invoker that can wrap the engine executor with durable runtime plumbing. */
    responseActionInvoker?: ResponseActionInvoker<SubmitResult> | null;
    /** Host precondition evaluator for Response Actions that declare FEL preconditions. */
    evaluateActionPrecondition?: (precondition: Precondition, action: ResponseAction) => ResponseActionPreconditionResult;
    /** Effect-time FEL evaluator; receives an immutable invocation snapshot. */
    evaluateActionEffectExpression?: ResponseActionInvocationPorts<SubmitResult>['evaluateEffectExpression'];
    /** Host durable-effect adapter for non-hostEvent Response Action effects. */
    dispatchActionEffect?: (effect: EffectRequest, result: SubmitResult, action: ResponseAction, context: ResponseActionEffectDispatchContext) => ResponseActionEffectOutcome | void;
    /** Host idempotency-key resolver for durable Response Action effects. */
    resolveActionIdempotencyKey?: (effect: EffectRequest, action: ResponseAction, context: ResponseActionIdempotencyKeyContext) => string;
    children: React.ReactNode;
}
/**
 * Provides FormEngine and layout plan to descendant hooks and renderers.
 *
 * Accepts either a pre-built `engine` or a raw `definition` (creates engine internally).
 */
export declare function FormspecProvider(props: FormspecProviderProps): import("react/jsx-runtime").JSX.Element;
/** Access the FormspecContext. Throws if used outside FormspecProvider. */
export declare function useFormspecContext(): FormspecContextValue;
/**
 * Emit theme tokens as --formspec-* CSS custom properties.
 * Converts dotted token keys (e.g., `color.primary`) to `--formspec-color-primary`.
 *
 * `target` defaults to `document.documentElement` — a HOST may choose to paint
 * the document root, and the shipped examples do. `FormspecProvider` does not:
 * a renderer that writes tenant tokens to `<html>` makes a global mutation that
 * outlives the component and that a composing host can only clean up after,
 * never prevent. Always pass a target from inside a component.
 */
export declare function emitThemeTokens(tokens: Record<string, string | number>, target?: HTMLElement): void;
/** Recursive item lookup by dotted key path. */
export declare function findItemByKey(items: any[], key: string): any | null;
