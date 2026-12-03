/** @filedesc Reactive FormEngine: field signals, WASM-backed FEL evaluation, validation, and response assembly. */
import { parseJsonExact } from '@formspec-org/integrity-canonical';
import { freezeSourceMetadata, readSourceResult, sourceErrorMessage } from './instance-source.js';
import { diffEvalResults } from '../diff.js';
import { ExtensionConstraintEvaluators, } from '../extension-constraints.js';
import { FelExtensionFunctions } from '../extension-functions.js';
import { analyzeFEL, getFELDependencies, } from '../fel/fel-api-runtime.js';
import { preactReactiveRuntime } from '../reactivity/preact-runtime.js';
import { LocaleStore } from '../locale.js';
import { FetchIssuerFetcher } from '../issuer/IssuerFetcher.js';
import { IssuerStore } from '../issuer/IssuerStore.js';
import { createFieldViewModel, resolveItemHelpText, resolveItemLabel, } from '../field-view-model.js';
import { createFormViewModel } from '../form-view-model.js';
import { wasmAssembleCandidate, wasmCreateFelContext, wasmCreateRepeatRow, wasmCreateResponse, wasmEvaluateDefinition, wasmEvaluateFiled, wasmResponseSubjectId, } from '../wasm-bridge-runtime.js';
import { resolveOptionSetsOnDefinition, } from './definition-setup.js';
import { definitionHasWarningExplanations, EMPTY_WARNING_REVIEW, emptyWarningReview, isStamped, matchesEntry, sameAnswer, stripExplanationStamp, warningReview, } from './warning-explanations.js';
import { captureDraftData } from './draft-snapshot.js';
import { registerDraftEditVersionSignal } from './draft-edit-signal.js';
import { validateInstanceDataAgainstSchema } from './instance-schema.js';
import { patchDeltaSignalsFromWasm, patchErrorSignalsFromWasm, patchValueSignalsFromWasm, } from './reactive-patches.js';
import { clearRepeatIndexedSubtree, snapshotRepeatRow, } from './repeat-ops.js';
import { buildFormspecResponseEnvelope, buildValidationReportEnvelope, collectRelevantValidationResults, collectTimedShapeValidationResults, migrateResponseData, resolvePinnedDefinition, } from './response-assembly.js';
import { mergeWasmEvalWithExternalValidations, wasmEvaluateDefinitionPayload, } from './wasm-fel.js';
import { felContextSchema, felContextSnapshot } from './fel-context.js';
import { appendPath, cloneValue, coerceFieldValue, deepEqual, getNestedValue, getScopeAncestors, isJsonRecord, isEmptyValue, makeValidationResult, normalizeRemoteOptions, parentPathOf, parseInstanceTarget, resolveNowProvider, setNestedPathValue, splitIndexedPath, toBasePath, toValidationResult, } from './helpers.js';
import { DefaultValidationProfileResolver, } from '../validation/index.js';
export class FormEngine {
    constructor(definition, options = {}) {
        this.signals = {};
        this.relevantSignals = {};
        this.requiredSignals = {};
        this.readonlySignals = {};
        this.errorSignals = {};
        this.validationResults = {};
        /** Who last wrote each field (`'user'` by default, `'assist'` for Assist-driven writes); null until written. */
        this.writeSources = {};
        this.shapeResults = {};
        this.repeats = {};
        this.optionSignals = {};
        this.optionStateSignals = {};
        this.variableSignals = {};
        /** Own-key JSON data map; valid source names never inherit Object prototype values. */
        this.instanceData = Object.create(null);
        this._draftEditDirty = false;
        this._bindConfigs = {};
        this._fieldItems = new Map();
        /** `dataType` of every field Item by base path, from the definition (FEL value tagging, scope checks). */
        this._fieldDataTypes = {};
        /** WASM-resident FEL context for ad-hoc reads, reloaded when `key` (the engine's state epoch) changes. */
        this._felContext = null;
        this._groupItems = new Map();
        this._shapeTiming = new Map();
        this._displaySignalPaths = new Set();
        this._calculatedFields = new Set();
        this._calculatedPaths = new Set();
        this._indexedBinds = {};
        this._registryEntries = new Map();
        /** Host FEL extension functions (Core §3.12), passed to every Rust evaluation. */
        this._extensionFunctions = new FelExtensionFunctions();
        /** Host extension constraint evaluators (Core §8.1), tried before built-in validators. */
        this._extensionConstraints = new ExtensionConstraintEvaluators();
        this._pendingExplanationState = null;
        this._pendingSubmitEvaluation = null;
        this._responseInstanceNewer = Object.create(null);
        this._registryDocuments = [];
        this._resolvedOptionSets = Object.create(null);
        this._resolvedOptionUris = Object.create(null);
        this._remoteOptionsAbort = new AbortController();
        this._remoteOptionsTasks = [];
        this._instanceSourceAbort = new AbortController();
        this._pendingInstanceSources = new Set();
        this._pendingCreationPaths = new Set();
        this._creationDiagnostics = [];
        this._failedSeedPaths = new Set();
        this._instanceSourceOutcomes = Object.create(null);
        this._disposed = false;
        this._instanceSourceTasks = [];
        this._variableSignalKeys = new Map();
        this._derivationTraceCache = new Map();
        this._externalValidation = [];
        this._fieldViewModels = {};
        this._itemLabelSignals = new Map();
        /** Hint / description signals for Items with no field view model, keyed `<property>:<instance path>`. */
        this._itemHelpTextSignals = new Map();
        this._data = Object.create(null);
        /** Undeclared properties captured from loaded Response data, keyed by Response `data` scope path. */
        this._undeclaredData = new Map();
        this._previousEvalResult = null;
        this._fullResult = null;
        this._issuerResolutionEpoch = 0;
        this._resolvedIssuerEpoch = -1;
        this._runtimeContext = {
            nowProvider: () => new Date(),
        };
        const { runtimeContext, registryEntries, reactiveRuntime = preactReactiveRuntime, issuerFetcher, issuerOverride, extensionFunctions, extensionConstraints, } = options;
        this._instanceSourceResolver = options.instanceSourceResolver;
        this._responseSubject = cloneValue(options.responseSubject ?? undefined);
        // A declared subject's id is Core's hash of its keys, never the host's claim.
        if (this._responseSubject && definition.subject)
            delete this._responseSubject.id;
        if (this._responseSubject && !definition.subject && this._responseSubject.id === undefined) {
            throw new Error('A host entity subject needs responseSubject.id when the Definition declares no subject');
        }
        this._responseInstanceResolutions = Object.assign(Object.create(null), cloneValue(options.responseInstanceResolutions ?? {}));
        this._referencedRowKeys = Object.assign(Object.create(null), cloneValue(options.referencedRowKeys ?? {}));
        this._rx = reactiveRuntime;
        const initialExplanations = options.draftSnapshot?.explanations
            ? options.draftSnapshot.explanations.map(raw => {
                const edit = stripExplanationStamp(raw);
                return options.savedExplanations?.find(entry => isStamped(entry) && sameAnswer(edit, entry)) ?? edit;
            })
            : cloneValue(options.savedExplanations ?? []);
        this._explanations = this._rx.signal(cloneValue(initialExplanations));
        this._issuerStore = new IssuerStore(issuerFetcher ?? new FetchIssuerFetcher());
        this._validationProfileResolver = new DefaultValidationProfileResolver();
        this._issuerOverride = issuerOverride;
        this.instanceVersion = this._rx.signal(0);
        this.structureVersion = this._rx.signal(0);
        this._evaluationVersion = this._rx.signal(0);
        this.evaluationVersion = this._evaluationVersion;
        this._draftEditVersion = this._rx.signal(0);
        registerDraftEditVersionSignal(this, this._draftEditVersion);
        this._explanationRefreshVersion = this._rx.signal(0);
        this.explanationRefreshVersion = this._explanationRefreshVersion;
        this._labelContextSignal = this._rx.signal(null);
        this.definition = cloneValue(definition);
        this._hasWarningExplanations = definitionHasWarningExplanations(this.definition);
        this._hasSubmitTimingShapes = (this.definition.shapes ?? []).some((shape) => (shape.timing ?? 'continuous') === 'submit');
        this._explanationState = this._rx.computed(() => {
            const explanations = this._explanations.value;
            const evaluationVersion = this._evaluationVersion.value;
            const hasHeld = this.getHeldNonRelevantPaths().length > 0;
            if (!this._hasWarningExplanations && !hasHeld) {
                return explanations.length === 0
                    ? EMPTY_WARNING_REVIEW
                    : freezeSourceMetadata(emptyWarningReview(explanations));
            }
            const refreshVersion = this._explanationRefreshVersion.value;
            const pending = this._pendingExplanationState;
            this._pendingExplanationState = null;
            const reused = pending
                && pending.evaluationVersion === evaluationVersion
                && pending.explanations === explanations
                && pending.refreshVersion === refreshVersion
                ? pending.state
                : null;
            return freezeSourceMetadata(reused ?? this.reviewWarnings());
        });
        if ([options.responseData, options.savedResponseData, options.draftSnapshot].filter(value => value !== undefined).length > 1) {
            throw new Error('Supply one of responseData, savedResponseData, or draftSnapshot');
        }
        if (options.draftSnapshot)
            this.assertDraftSnapshot(options.draftSnapshot);
        // Locale store — direction mode from formPresentation.direction or 'ltr'
        const directionMode = definition.formPresentation?.direction ?? 'ltr';
        this._localeStore = new LocaleStore(this._rx, directionMode, {
            kind: 'definition',
            url: definition.url,
        });
        this.localeSignal = this._localeStore.version;
        this._variableDefs = [...(this.definition.variables ?? [])];
        if (runtimeContext) {
            this.setRuntimeContext(runtimeContext);
        }
        for (const [name, registration] of Object.entries(extensionFunctions ?? {})) {
            this._extensionFunctions.register(name, registration);
        }
        for (const [name, registration] of Object.entries(extensionConstraints ?? {})) {
            this._extensionConstraints.register(name, registration);
        }
        if (registryEntries) {
            for (const entry of registryEntries) {
                if (entry?.name) {
                    this._registryEntries.set(entry.name, entry);
                }
            }
            this._registryDocuments = [{ entries: registryEntries }];
        }
        if (options.resolvedOptions) {
            this.seedResolvedOptions(options.resolvedOptions);
        }
        this.initializeOptionSignals();
        this.initializeInstances(options.loadExternalSources !== false);
        this.initializeBindConfigs(this.definition.items);
        this.rejectInstancePathBinds();
        this.registerItems(this.definition.items);
        try {
            const saved = options.draftSnapshot?.data ?? options.savedResponseData;
            if (saved !== undefined) {
                this.loadItemsData(this.definition.items, saved, '');
            }
            const input = saved ?? this.createResponseData(options.responseData ?? {});
            this._evaluate(null, true, input);
            // The first evaluation checked the subject before anything else; hash it once, only if it passed.
            // Rust accepts a declared subject only with its type and keys.
            const subject = this._responseSubject;
            if (subject && this.definition.subject && !this.hasSubjectRefusal()) {
                subject.id = wasmResponseSubjectId(subject.type, subject.keys);
            }
        }
        catch (error) {
            this.dispose();
            throw error;
        }
        if (options.loadExternalSources !== false && !this.hasSubjectRefusal())
            this.initializeRemoteOptions();
        // Create form-level view model (after first evaluate so validation is available)
        this._formViewModel = createFormViewModel({
            rx: this._rx,
            localeStore: this._localeStore,
            getDefinitionTitle: () => this.definition.title ?? '',
            getDefinitionDescription: () => this.definition.description ?? '',
            getPageTitle: () => undefined,
            getPageDescription: () => undefined,
            interpolate: (template) => this._interpolate(template),
            getValidationCounts: () => {
                const report = this.getValidationReport();
                return {
                    errors: report.counts?.error ?? 0,
                    warnings: report.counts?.warning ?? 0,
                    infos: report.counts?.info ?? 0,
                };
            },
            getIsValid: () => this.getValidationReport().valid,
        });
    }
    static resolvePinnedDefinition(response, definitions) {
        return resolvePinnedDefinition(response, definitions);
    }
    get formPresentation() {
        return this.definition.formPresentation ?? null;
    }
    setRuntimeContext(context = {}) {
        if (Object.prototype.hasOwnProperty.call(context, 'now')) {
            this._runtimeContext.nowProvider = resolveNowProvider(context.now);
        }
        if (Object.prototype.hasOwnProperty.call(context, 'locale') && context.locale) {
            this._runtimeContext.locale = context.locale;
            this._localeStore.setLocale(context.locale);
        }
        if (Object.prototype.hasOwnProperty.call(context, 'timeZone')) {
            this._runtimeContext.timeZone = context.timeZone;
        }
        if (Object.prototype.hasOwnProperty.call(context, 'seed')) {
            this._runtimeContext.seed = context.seed;
        }
        if (Object.prototype.hasOwnProperty.call(context, 'meta')) {
            this._runtimeContext.meta = context.meta;
        }
        if (this._fullResult) {
            this._evaluate();
        }
    }
    setIssuerOverride(source) {
        this._issuerResolutionEpoch += 1;
        this._issuerOverride = source;
        this._resolvedIssuer = undefined;
        this._resolvedIssuerEpoch = -1;
        this._issuerResolutionPromise = undefined;
    }
    async getResolvedIssuer() {
        if (!this._issuerResolutionPromise) {
            const epoch = this._issuerResolutionEpoch;
            let promise;
            promise = this._issuerStore.resolve({
                definitionIssuer: definitionIssuerSource(this.definition),
                hostOverride: this._issuerOverride,
            }).then((resolved) => {
                if (this._issuerResolutionEpoch === epoch && this._issuerResolutionPromise === promise) {
                    this._resolvedIssuer = resolved;
                    this._resolvedIssuerEpoch = epoch;
                }
                return resolved;
            });
            this._issuerResolutionPromise = promise;
        }
        return this._issuerResolutionPromise;
    }
    getOptions(path) {
        return this.optionSignals[toBasePath(path)]?.value ?? [];
    }
    getOptionsSignal(path) {
        return this.optionSignals[toBasePath(path)];
    }
    getOptionsState(path) {
        return this.optionStateSignals[toBasePath(path)]?.value ?? { loading: false, error: null };
    }
    getOptionsStateSignal(path) {
        return this.optionStateSignals[toBasePath(path)];
    }
    async waitForRemoteOptions() {
        await Promise.allSettled(this._remoteOptionsTasks);
    }
    getResolvedOptions() {
        const optionSets = {};
        for (const name of Object.keys(this._resolvedOptionSets).sort()) {
            optionSets[name] = [...new Set(this._resolvedOptionSets[name].map((entry) => entry.value))].sort();
        }
        const uris = {};
        for (const uri of Object.keys(this._resolvedOptionUris).sort()) {
            uris[uri] = [...new Set(this._resolvedOptionUris[uri].map((entry) => entry.value))].sort();
        }
        return { optionSets, uris };
    }
    async waitForInstanceSources() {
        await Promise.allSettled(this._instanceSourceTasks);
        return freezeSourceMetadata(cloneValue(this._instanceSourceOutcomes));
    }
    updateResponseInstanceResolutions(resolutions) {
        const instances = this.definition.instances;
        if (!instances)
            return;
        let changed = false;
        for (const [name, instance] of Object.entries(instances)) {
            if (!instance.response)
                continue;
            const hasNext = Object.prototype.hasOwnProperty.call(resolutions, name);
            const next = hasNext ? cloneValue(resolutions[name]) : undefined;
            const prev = this._responseInstanceResolutions[name];
            if (next) {
                if (!deepEqual(prev, next) || !deepEqual(this.instanceData[name], next.value)) {
                    this._responseInstanceResolutions[name] = next;
                    Object.defineProperty(this.instanceData, name, {
                        value: cloneValue(next.value),
                        enumerable: true,
                        writable: true,
                        configurable: true,
                    });
                    changed = true;
                }
            }
            else {
                if (prev !== undefined) {
                    delete this._responseInstanceResolutions[name];
                    changed = true;
                }
                delete this._responseInstanceNewer[name];
                if (instance.data !== undefined) {
                    const fallback = cloneValue(instance.data);
                    if (!deepEqual(this.instanceData[name], fallback)) {
                        Object.defineProperty(this.instanceData, name, {
                            value: fallback,
                            enumerable: true,
                            writable: true,
                            configurable: true,
                        });
                        changed = true;
                    }
                }
                else if (Object.prototype.hasOwnProperty.call(this.instanceData, name)) {
                    delete this.instanceData[name];
                    changed = true;
                }
            }
        }
        if (changed) {
            this.instanceVersion.value += 1;
            this._evaluate();
        }
    }
    getResponseInstanceNewer(instanceName) {
        const newer = this._responseInstanceNewer[instanceName];
        return newer ? cloneValue(newer) : undefined;
    }
    setInstanceValue(name, path, value) {
        this.writeInstanceValue(name, path, value);
        this._evaluate();
    }
    getInstanceData(name, path) {
        const data = this.instanceData[name];
        if (data === undefined) {
            return undefined;
        }
        if (!path) {
            return data;
        }
        return isJsonRecord(data) ? getNestedValue(data, path) : undefined;
    }
    getDisabledDisplay(path) {
        return this.bindAt(path)?.disabledDisplay ?? 'hidden';
    }
    getVariableValue(name, scopePath) {
        this._evaluationVersion.value;
        const scopes = this._fullResult?.scopedVariables ?? {};
        const path = scopePath.split('.');
        const prefixes = path.map((_, index) => path.slice(0, index + 1).join('.'));
        if (!['#', ...prefixes].some(scope => Object.prototype.hasOwnProperty.call(scopes[scope] ?? {}, name))) {
            return undefined;
        }
        return this.compileExpression(`@${name}`, scopePath)();
    }
    /** Appends a row and returns its index; `undefined` when the path is not repeatable or already at `maxRepeat` (Core §4.2.2). */
    addRepeatInstance(itemName) {
        const path = this.resolveRepeatPath(itemName);
        const item = this._groupItems.get(path);
        if (!item?.repeatable) {
            return undefined;
        }
        const index = this.repeats[path]?.value ?? 0;
        if (item.maxRepeat !== undefined && index >= item.maxRepeat) {
            return undefined;
        }
        const created = wasmCreateRepeatRow(this.definition, this._refusedInput ?? this.editingData(), path, this.creationContext(), this._extensionFunctions);
        if (!created || created.refused)
            return undefined;
        this._rx.batch(() => {
            this._pendingCreationPaths.delete(path);
            this._failedSeedPaths.delete(path);
            for (const pending of created.pending)
                this._pendingCreationPaths.add(pending);
            this.appendRepeatRow(path, item);
            this.loadItemsData(item.children ?? [], created.data, `${path}[${index}]`, false, `${this.dataPathOfModelPath(path)}[${index}]`);
            this._evaluate();
        });
        return index;
    }
    removeRepeatInstance(itemName, index) {
        const path = this.resolveRepeatPath(itemName);
        const item = this._groupItems.get(path);
        const count = this.repeats[path]?.value ?? 0;
        if (!item?.repeatable || index < 0 || index >= count) {
            return;
        }
        this._rx.batch(() => {
            this.rebuildRepeatRows(path, item, index);
            const prefix = `${path}[`;
            const shift = (fieldPath) => {
                if (!fieldPath.startsWith(prefix))
                    return [fieldPath];
                const end = fieldPath.indexOf(']', prefix.length);
                const row = Number(fieldPath.slice(prefix.length, end));
                if (row === index)
                    return [];
                return [row > index ? `${prefix}${row - 1}${fieldPath.slice(end)}` : fieldPath];
            };
            this._pendingCreationPaths = new Set([...this._pendingCreationPaths].flatMap(shift));
            const shiftFindings = (findings) => findings.flatMap(finding => shift(finding.path).map(path => path === finding.path ? finding : { ...finding, path }));
            this._externalValidation.splice(0, this._externalValidation.length, ...shiftFindings(this._externalValidation));
            const previous = this._fullResult;
            this._evaluate(previous && {
                nonRelevant: previous.nonRelevant.flatMap(shift),
            }, false, this.editingData());
        });
    }
    /** Resume saved Response data with its exact row counts and answered fields. */
    loadResponseData(data, explanations = []) {
        if (!isJsonRecord(data))
            throw new TypeError('Response data must be a JSON object');
        this._rx.batch(() => {
            this._refusedCreation = undefined;
            this._explanations.value = cloneValue(explanations);
            this._pendingCreationPaths.clear();
            this._creationDiagnostics.length = 0;
            this._failedSeedPaths.clear();
            this.loadItemsData(this.definition.items, data, '', true);
            this._evaluate(null, false, data);
        });
    }
    editingData() {
        return captureDraftData(this.definition.items, path => this._data[path], path => this._pendingCreationPaths.has(path) || this._failedSeedPaths.has(path)
            ? undefined : this.repeats[path].value, scopePath => this._undeclaredData.get(scopePath)?.entries() ?? []);
    }
    getDraftSnapshot() {
        const data = this.editingData();
        return cloneValue({
            definitionUrl: this.definition.url,
            definitionVersion: this.definition.version,
            data,
        });
    }
    loadDraftSnapshot(snapshot, explanations = []) {
        this.assertDraftSnapshot(snapshot);
        const merged = snapshot.explanations
            ? snapshot.explanations.map(raw => {
                const edit = stripExplanationStamp(raw);
                return explanations.find(entry => isStamped(entry) && sameAnswer(edit, entry)) ?? edit;
            })
            : cloneValue(explanations);
        this.loadResponseData(snapshot.data, merged);
    }
    getExplanationEntries() {
        return cloneValue(this._explanations.value);
    }
    getExplanationState() {
        return this._explanationState.value;
    }
    hasWarningExplanations() {
        return this._hasWarningExplanations;
    }
    getHeldNonRelevantValues() {
        this._evaluationVersion.value;
        return cloneValue((this._fullResult?.heldNonRelevantValues ?? {}));
    }
    getHeldNonRelevantPaths() {
        this._evaluationVersion.value;
        return Object.keys(this._fullResult?.heldNonRelevantValues ?? {}).sort();
    }
    hasSubmitTimingShapes() {
        return this._hasSubmitTimingShapes;
    }
    reviewWarnings() {
        if (!this._hasWarningExplanations && this.getHeldNonRelevantPaths().length === 0) {
            const entries = this._explanations.value;
            return entries.length === 0 ? EMPTY_WARNING_REVIEW : emptyWarningReview(entries);
        }
        return warningReview(this.evaluateResultForTrigger('submit'), this._explanations.value);
    }
    refreshExplanationState(state) {
        const refreshVersion = this._explanationRefreshVersion.value + 1;
        this._pendingExplanationState = {
            evaluationVersion: this._evaluationVersion.value,
            explanations: this._explanations.value,
            refreshVersion,
            state,
        };
        this._explanationRefreshVersion.value = refreshVersion;
    }
    setExplanation(shapeId, path, answer) {
        const finding = this.reviewWarnings().findings.find(f => f.shapeId === shapeId && f.path === path);
        if (!finding || finding.mode === 'acknowledge') {
            throw new Error('This warning has no current instance explanation');
        }
        if (finding.mode === 'explain' && !answer.text)
            throw new Error('This warning requires explanation text');
        this.writeExplanation({
            shapeId, path, basis: finding.basis, ...(answer.text === undefined ? {} : { text: answer.text }),
        });
    }
    acknowledge(code, options) {
        if ('parties' in this.definition)
            throw new Error('Group acknowledgement requires a bound party');
        const state = this.reviewWarnings();
        const finding = state.findings.find(f => f.code === code && f.mode === 'acknowledge');
        const group = state.groups.find(g => g.code === code);
        if (options?.expectedBasis !== undefined) {
            if (!group || finding?.mode !== 'acknowledge' || finding.groupBasis !== options.expectedBasis) {
                this.refreshExplanationState(state);
                return false;
            }
        }
        else if (!group || finding?.mode !== 'acknowledge') {
            throw new Error('No current warnings to acknowledge');
        }
        const [first, ...rest] = group.paths;
        this.writeExplanation({ group: true, code, paths: [first, ...rest], basis: finding.groupBasis });
        return true;
    }
    writeExplanation(entry) {
        const entries = this._explanations.value;
        const index = entries.findIndex(current => matchesEntry(current, entry));
        if (index < 0) {
            this._rx.batch(() => {
                this._explanations.value = [...entries, entry];
                this._draftEditVersion.value += 1;
            });
        }
        else if (!sameAnswer(entries[index], entry)) {
            this._rx.batch(() => {
                this._explanations.value = entries.map((current, i) => i === index ? entry : current);
                this._draftEditVersion.value += 1;
            });
        }
    }
    removeExplanation(key) {
        const next = this._explanations.value.filter(entry => !matchesEntry(entry, key));
        const changed = next.length !== this._explanations.value.length;
        this._rx.batch(() => {
            this._explanations.value = next;
            if (changed)
                this._draftEditVersion.value += 1;
        });
    }
    acceptSavedExplanations(entries, options) {
        const current = this._explanations.value;
        let saved;
        if (options?.base !== undefined) {
            const base = options.base;
            saved = [];
            for (const local of current) {
                const committed = entries.find(entry => matchesEntry(local, entry));
                const baseEntry = base.find(entry => matchesEntry(local, entry));
                if (committed && sameAnswer(local, committed)) {
                    saved.push(committed);
                }
                else if (baseEntry && sameAnswer(local, baseEntry)) {
                    if (committed)
                        saved.push(committed);
                }
                else {
                    saved.push(local);
                }
            }
            for (const committed of entries) {
                if (saved.some(existing => matchesEntry(existing, committed)))
                    continue;
                const baseEntry = base.find(entry => matchesEntry(committed, entry));
                if (!baseEntry || !sameAnswer(baseEntry, committed)) {
                    saved.push(committed);
                }
            }
        }
        else {
            saved = current.map(edit => entries.find(entry => sameAnswer(edit, entry)) ?? edit);
            if (options?.mergeMissing) {
                for (const entry of entries) {
                    if (!saved.some(existing => matchesEntry(existing, entry))) {
                        saved.push(entry);
                    }
                }
            }
        }
        if (!deepEqual(saved, current))
            this._explanations.value = cloneValue(saved);
    }
    assertDraftSnapshot(snapshot) {
        if (snapshot.definitionUrl !== this.definition.url || snapshot.definitionVersion !== this.definition.version) {
            throw new Error('Draft Definition pin does not match the form Definition');
        }
        if (!isJsonRecord(snapshot.data))
            throw new TypeError('Draft data must be a JSON object');
    }
    loadItemsData(items, data, prefix, replace = false, dataScope = '') {
        if (replace && dataScope === '') {
            this._undeclaredData.clear();
        }
        const fields = [];
        const fieldByKey = new Map();
        const groups = [];
        const groupByKey = new Map();
        const collectScope = (list, modelPrefix) => {
            for (const item of list) {
                if (item.type === 'display')
                    continue;
                const modelPath = modelPrefix ? `${modelPrefix}.${item.key}` : item.key;
                if (item.type === 'field') {
                    const entry = { item, modelPath };
                    fields.push(entry);
                    fieldByKey.set(item.key, entry);
                    collectScope(item.children ?? [], modelPath);
                }
                else if (item.type === 'group') {
                    const dataPath = dataScope ? `${dataScope}.${item.key}` : item.key;
                    const entry = { item, modelPath, dataPath };
                    groups.push(entry);
                    groupByKey.set(item.key, entry);
                }
            }
        };
        collectScope(items, prefix);
        const hasDependentItem = (list, key) => list.some(item => (item.type !== 'display' && item.key === key)
            || (item.type === 'field' && hasDependentItem(item.children ?? [], key)));
        const fieldValues = new Map();
        const groupObjects = new Map();
        const groupRows = new Map();
        const undeclared = new Map();
        const placeEntry = (rawKey, rawVal) => {
            const directField = fieldByKey.get(rawKey);
            if (directField) {
                fieldValues.set(directField.modelPath, rawVal);
                return;
            }
            const directGroup = groupByKey.get(rawKey);
            if (directGroup) {
                if (directGroup.item.repeatable) {
                    const rows = groupRows.get(rawKey) ?? [];
                    if (Array.isArray(rawVal)) {
                        for (let i = 0; i < rawVal.length; i += 1) {
                            while (rows.length <= i)
                                rows.push({});
                            const row = rawVal[i];
                            if (isJsonRecord(row))
                                Object.assign(rows[i], row);
                        }
                    }
                    groupRows.set(rawKey, rows);
                }
                else {
                    const obj = groupObjects.get(rawKey) ?? {};
                    if (isJsonRecord(rawVal))
                        Object.assign(obj, rawVal);
                    groupObjects.set(rawKey, obj);
                }
                return;
            }
            const dot = rawKey.indexOf('.');
            const segment = dot === -1 ? rawKey : rawKey.slice(0, dot);
            const rest = dot === -1 ? undefined : rawKey.slice(dot + 1);
            const indexed = /^([^[\]]+)\[(\d+)\]$/.exec(segment);
            const name = indexed ? indexed[1] : segment;
            const index = indexed ? Number(indexed[2]) : undefined;
            const flatGroup = groupByKey.get(name);
            if (flatGroup) {
                if (flatGroup.item.repeatable && index !== undefined) {
                    const rows = groupRows.get(name) ?? [];
                    while (rows.length <= index)
                        rows.push({});
                    if (rest !== undefined) {
                        rows[index][rest] = rawVal;
                    }
                    else if (isJsonRecord(rawVal)) {
                        Object.assign(rows[index], rawVal);
                    }
                    groupRows.set(name, rows);
                    return;
                }
                if (!flatGroup.item.repeatable && index === undefined && rest !== undefined) {
                    const obj = groupObjects.get(name) ?? {};
                    obj[rest] = rawVal;
                    groupObjects.set(name, obj);
                    return;
                }
            }
            const flatField = fieldByKey.get(name);
            if (flatField && index === undefined && rest !== undefined) {
                const nextSeg = rest.includes('.') ? rest.slice(0, rest.indexOf('.')) : rest;
                const nextName = nextSeg.replace(/\[\d+\]$/, '');
                if (hasDependentItem(flatField.item.children ?? [], nextName)) {
                    placeEntry(rest, rawVal);
                    return;
                }
            }
            undeclared.set(rawKey, cloneValue(rawVal));
        };
        for (const [key, value] of Object.entries(data)) {
            placeEntry(key, value);
        }
        if (undeclared.size > 0) {
            let bucket = this._undeclaredData.get(dataScope);
            if (!bucket) {
                bucket = new Map();
                this._undeclaredData.set(dataScope, bucket);
            }
            for (const [key, value] of undeclared) {
                bucket.set(key, value);
            }
        }
        for (const { modelPath } of fields) {
            const present = fieldValues.has(modelPath);
            if ((present || replace) && !this.isCalculated(modelPath)) {
                this.storeFieldValue(modelPath, present ? fieldValues.get(modelPath) : undefined);
                if (replace)
                    this.writeSources[modelPath].value = null;
            }
        }
        for (const { item, modelPath, dataPath } of groups) {
            if (item.repeatable) {
                const present = groupRows.has(item.key);
                if (!present && !replace)
                    continue;
                const rows = groupRows.get(item.key) ?? [];
                if (this.repeats[modelPath].value > rows.length) {
                    this.clearRepeatSubtree(modelPath, rows.length);
                    this.repeats[modelPath].value = rows.length;
                    this._draftEditDirty = true;
                    this.structureVersion.value += 1;
                }
                while (this.repeats[modelPath].value < rows.length) {
                    this.appendRepeatRow(modelPath, item);
                }
                rows.forEach((row, index) => {
                    this.loadItemsData(item.children ?? [], row, `${modelPath}[${index}]`, replace, `${dataPath}[${index}]`);
                });
            }
            else {
                const present = groupObjects.has(item.key);
                if (!present && !replace)
                    continue;
                this.loadItemsData(item.children ?? [], groupObjects.get(item.key) ?? {}, modelPath, replace, dataPath);
            }
        }
    }
    /** Translate a Definition model path (which includes scalar field ancestors) to a Response `data` scope path. */
    dataPathOfModelPath(modelPath) {
        if (!modelPath)
            return '';
        const parts = modelPath.split('.');
        let currentModel = '';
        const dataParts = [];
        for (const part of parts) {
            const indexed = /^([^[\]]+)(\[\d+\])$/.exec(part);
            const key = indexed ? indexed[1] : part;
            const suffix = indexed ? indexed[2] : '';
            const baseModel = currentModel ? `${currentModel}.${key}` : key;
            const item = this._groupItems.get(toBasePath(baseModel));
            currentModel = currentModel ? `${currentModel}.${part}` : part;
            if (item?.type === 'group') {
                dataParts.push(`${key}${suffix}`);
            }
        }
        return dataParts.join('.');
    }
    creationContext(pendingPaths) {
        return {
            nowIso: this.nowISO(),
            ...(this._runtimeContext.locale ? { locale: this._runtimeContext.locale } : {}),
            registryDocuments: this._registryDocuments,
            instances: this.instanceData,
            pendingInstances: [...this._pendingInstanceSources],
            pendingPaths,
            subjectType: this._responseSubject && (this._responseSubject.type ?? null),
            subjectKeys: this._responseSubject?.keys,
        };
    }
    createResponseData(data, pendingPaths) {
        const created = wasmCreateResponse(this.definition, data, this.creationContext(pendingPaths), this._extensionFunctions);
        const refusal = created.diagnostics.find(diagnostic => this.isCalculationRefusal(diagnostic.code));
        if (refusal)
            throw new Error(refusal.message);
        this._refusedCreation = created.refused ? { pendingPaths } : undefined;
        if (created.refused) {
            // Evaluation reports the authored Definition finding.
            this.loadItemsData(this.definition.items, created.data, '');
            return created.data;
        }
        this._pendingCreationPaths = new Set(created.pending);
        for (const diagnostic of created.diagnostics) {
            this._creationDiagnostics.push(diagnostic);
            // Missing source arrays still use the authored repeat minimum.
            if (diagnostic.code !== 'SEED_SOURCE_UNAVAILABLE')
                this._failedSeedPaths.add(diagnostic.path);
        }
        this.loadItemsData(this.definition.items, created.data, '');
        return created.data;
    }
    appendRepeatRow(path, item) {
        const index = this.repeats[path].value;
        this._draftEditDirty = true;
        this._rx.batch(() => {
            this.repeats[path].value = index + 1;
            this.registerItems(item.children ?? [], `${path}[${index}]`);
            this.structureVersion.value += 1;
        });
    }
    /** Reindex the surviving rows with their nested shape, values and prefill protection. */
    rebuildRepeatRows(path, item, removedIndex) {
        this._draftEditDirty = true;
        const children = item.children ?? [];
        const rows = [];
        for (let current = 0; current < this.repeats[path].value; current += 1) {
            if (current === removedIndex)
                continue;
            rows.push(snapshotRepeatRow(children, `${path}[${current}]`, fieldPath => ({
                value: this._data[fieldPath],
                writeSource: this.writeSources[fieldPath]?.value ?? null,
            }), repeatPath => this.repeats[repeatPath]?.value ?? 0));
        }
        this._rx.batch(() => {
            const repeatDataPath = this.dataPathOfModelPath(path);
            const dataPrefix = `${repeatDataPath}[`;
            const shiftedUndeclared = [];
            for (const [scope, bucket] of this._undeclaredData.entries()) {
                if (!scope.startsWith(dataPrefix))
                    continue;
                const end = scope.indexOf(']', dataPrefix.length);
                if (end === -1)
                    continue;
                const row = Number(scope.slice(dataPrefix.length, end));
                if (row === removedIndex)
                    continue;
                const nextScope = row > removedIndex
                    ? `${dataPrefix}${row - 1}${scope.slice(end)}`
                    : scope;
                shiftedUndeclared.push([nextScope, new Map(bucket)]);
            }
            this.clearRepeatSubtree(path);
            for (const [nextScope, bucket] of shiftedUndeclared) {
                this._undeclaredData.set(nextScope, bucket);
            }
            this.repeats[path].value = rows.length;
            for (const [index, row] of rows.entries()) {
                const rowPath = `${path}[${index}]`;
                this.registerItems(children, rowPath);
                for (const { path: relativePath, item: repeatItem, count } of row.repeats) {
                    const repeatPath = `${rowPath}.${relativePath}`;
                    this.clearRepeatSubtree(repeatPath);
                    this.repeats[repeatPath].value = count;
                    for (let nested = 0; nested < count; nested += 1) {
                        this.registerItems(repeatItem.children ?? [], `${repeatPath}[${nested}]`);
                    }
                }
                for (const { path: relativePath, value, writeSource } of row.fields) {
                    const fieldPath = `${rowPath}.${relativePath}`;
                    this.storeFieldValue(fieldPath, value);
                    this.signals[fieldPath].value = value ?? null;
                    this.writeSources[fieldPath].value = writeSource;
                }
            }
            // The rebuilt signals need their evaluated state even when it matches the old index.
            const previous = this._previousEvalResult;
            if (previous) {
                const prefix = `${path}[`;
                const keepPath = (fieldPath) => !(fieldPath.startsWith(prefix) && Object.prototype.hasOwnProperty.call(this.requiredSignals, fieldPath));
                const keepFlags = (flags) => Object.fromEntries(Object.entries(flags).filter(([fieldPath]) => keepPath(fieldPath)));
                this._previousEvalResult = {
                    ...previous,
                    nonRelevant: previous.nonRelevant.filter(keepPath),
                    required: keepFlags(previous.required),
                    readonly: keepFlags(previous.readonly),
                    validations: previous.validations.filter(({ path: resultPath, shapeId }) => shapeId || !resultPath.startsWith(prefix)),
                };
            }
            this.structureVersion.value += 1;
        });
    }
    compileExpression(expression, currentItemName = '') {
        return () => {
            this._evaluationVersion.value;
            this.instanceVersion.value;
            this.structureVersion.value;
            // compileExpression is a public API — propagate errors (unlike internal evaluation).
            return parseJsonExact(this.felContext().evaluate(expression, currentItemName, true, this.nowISO(), this._extensionFunctions)).value;
        };
    }
    setValue(name, value, options = {}) {
        var _a;
        if (typeof name !== 'string') {
            throw new TypeError('setValue path cannot be null');
        }
        const basePath = toBasePath(name);
        const instanceTarget = this.instanceTargetUnlessItem(name, basePath);
        if (instanceTarget) {
            this.writeInstanceValue(instanceTarget.instanceName, instanceTarget.instancePath, value);
            this._evaluate();
            return;
        }
        if (this.writeFieldData(name, value, basePath)) {
            this._pendingCreationPaths.delete(name);
            ((_a = this.writeSources)[name] ?? (_a[name] = this._rx.signal(null))).value = options.source ?? 'user';
            this._evaluate(undefined, false, this.editingData());
        }
    }
    /** Coerces and stores a field value without evaluating; false for calculated or undeclared fields. */
    writeFieldData(name, value, basePath = toBasePath(name)) {
        if (this.isCalculated(name, basePath)) {
            return false;
        }
        const item = this._fieldItems.get(basePath);
        if (!item) {
            return false;
        }
        const bind = this.bindAt(name, basePath);
        this.storeFieldValue(name, coerceFieldValue(item, bind, this.definition, value));
        return true;
    }
    isCalculated(path, basePath = toBasePath(path)) {
        return this._calculatedFields.has(basePath) || this._calculatedPaths.has(path);
    }
    bindAt(path, basePath = toBasePath(path)) {
        const indexed = this._indexedBinds[path];
        return indexed ? { ...this._bindConfigs[basePath], ...indexed } : this._bindConfigs[basePath];
    }
    storeFieldValue(path, value) {
        const hadKey = Object.prototype.hasOwnProperty.call(this._data, path);
        if (value === undefined) {
            if (hadKey) {
                delete this._data[path];
                this._draftEditDirty = true;
            }
        }
        else {
            if (!hadKey || !deepEqual(this._data[path], value)) {
                this._draftEditDirty = true;
            }
            this._data[path] = cloneValue(value);
        }
    }
    /** Update Submit-time referenced repeat row keys across `(groupPath, keyField)` pairs (Core §4.2.2.2). */
    setReferencedRowKeys(keys) {
        this._rx.batch(() => {
            this._referencedRowKeys = Object.assign(Object.create(null), cloneValue(keys));
            this._evaluationVersion.value += 1;
        });
    }
    /** Whether the evaluator refused the supplied Response subject. */
    hasSubjectRefusal() {
        return this.subjectRefusal() !== undefined;
    }
    /** The evaluator's typed finding for a refused Response subject. */
    subjectRefusal(result = this._fullResult) {
        if (result?.refused !== true)
            return undefined;
        return result.validations.find(({ path }) => path === '#subjectType' || path === '#subjectKeys' || path.startsWith('#subjectKeys.'));
    }
    getValidationReport(options = { profile: 'live' }) {
        this.assertValidationReportOptions(options, 'getValidationReport');
        const profile = options.profile ?? 'live';
        const trigger = this._validationProfileResolver.resolve(profile);
        if (trigger === 'disabled') {
            return null;
        }
        return this.produceValidation(trigger).report;
    }
    /** Report for `trigger` plus the expression diagnostics of the evaluation that produced it. */
    produceValidation(trigger) {
        let results = [];
        let diagnostics = this._fullResult?.diagnostics ?? [];
        const timestamp = this.nowISO();
        if (trigger === 'continuous') {
            for (const [path, signalRef] of Object.entries(this.validationResults)) {
                if (this.isPathRelevant(path)) {
                    results.push(...signalRef.value);
                }
            }
            for (const signalRef of Object.values(this.shapeResults)) {
                results.push(...signalRef.value);
            }
        }
        else {
            const result = this.evaluateResultForTrigger(trigger, timestamp);
            diagnostics = result.diagnostics;
            results = this.collectResponseValidationResults(result, trigger);
        }
        return {
            report: buildValidationReportEnvelope(results, timestamp, this.definition.url, this.definition.version),
            diagnostics: diagnostics.map((diagnostic) => ({ ...diagnostic })),
        };
    }
    collectResponseValidationResults(result, trigger) {
        if (trigger === 'demand') {
            return collectTimedShapeValidationResults(result, this._shapeTiming, 'demand');
        }
        if (trigger === 'submit') {
            return [
                ...result.validations.map(toValidationResult),
                ...collectRelevantValidationResults(result, this._externalValidation),
            ];
        }
        return collectRelevantValidationResults(result);
    }
    evaluateShape(shapeId) {
        const timing = this._shapeTiming.get(shapeId) ?? 'continuous';
        if (timing === 'demand') {
            return this.evaluateResultForTrigger('demand').validations
                .filter((result) => result.shapeId === shapeId)
                .map(toValidationResult);
        }
        if (!this._fullResult) {
            this._evaluate();
        }
        return this._fullResult?.validations
            .filter((result) => result.shapeId === shapeId)
            .map(toValidationResult) ?? [];
    }
    isPathRelevant(path) {
        if (!path) {
            return true;
        }
        const segments = splitIndexedPath(path);
        let current = '';
        for (const segment of segments) {
            current = current ? appendPath(current, segment) : segment;
            if (this.relevantSignals[current] && !this.relevantSignals[current].value) {
                return false;
            }
        }
        return true;
    }
    whyRelevant(path) {
        const basePath = toBasePath(path);
        const bindPath = this.findGoverningRelevanceBindPath(basePath);
        if (!bindPath) {
            return {
                bindId: null,
                expression: null,
                dependsOn: [],
                evaluatedAs: this.isPathRelevant(path),
            };
        }
        const expression = this._bindConfigs[bindPath]?.relevant ?? null;
        return {
            bindId: bindPath,
            expression,
            dependsOn: expression ? this.expressionDependencies(expression, bindPath) : [],
            evaluatedAs: this.relevantSignals[bindPath]?.value ?? this.isPathRelevant(bindPath),
        };
    }
    getDerivationTree(path) {
        const basePath = toBasePath(path);
        const calculate = this._bindConfigs[basePath]?.calculate;
        if (!calculate) {
            return [];
        }
        const version = this._evaluationVersion.value;
        const cached = this._derivationTraceCache.get(path);
        if (cached && cached.version === version) {
            return cached.trace.map((step) => cloneValue(step));
        }
        try {
            const result = parseJsonExact(this.felContext().evaluateTrace(calculate, path, true, this.nowISO(), this._extensionFunctions));
            const trace = Array.isArray(result.trace) ? result.trace : [];
            this._derivationTraceCache.set(path, {
                version,
                trace: trace.map((step) => cloneValue(step)),
            });
            return trace.map((step) => cloneValue(step));
        }
        catch {
            return [];
        }
    }
    getDownstreamImpact(path) {
        const source = toBasePath(path);
        const edges = this.downstreamDependencyEdges();
        const impacted = new Set();
        const queue = [source];
        while (queue.length > 0) {
            const current = queue.shift();
            for (const [dependency, targets] of edges.entries()) {
                if (!FormEngine.pathDependencyMatches(current, dependency)) {
                    continue;
                }
                for (const target of targets) {
                    if (target === source || impacted.has(target)) {
                        continue;
                    }
                    impacted.add(target);
                    queue.push(target);
                }
            }
        }
        return [...impacted].sort();
    }
    getFieldPaths() {
        return Object.keys(this._fieldViewModels).sort();
    }
    collectEvaluatedFields() {
        return Object.keys(this._fieldViewModels).map(path => ({
            path,
            relevant: this.isPathRelevant(path),
            readonly: this.readonlySignals[path]?.value ?? false,
            required: this.requiredSignals[path]?.value ?? false,
            empty: isEmptyValue(this.signals[path]?.value),
        }));
    }
    /** Read the current field flags and the requested validation profile, which defaults to live. */
    getEvaluatedFormState(options = {}) {
        // A repeat can add or remove the only field signals between evaluations.
        this._evaluationVersion.value;
        return { fields: this.collectEvaluatedFields(), report: this.getValidationReport(options) };
    }
    /**
     * Evaluate the Submit profile once at one clock and return both the Submit `EvaluatedFormState`
     * and the matching `ExplanationState`, without mutating signals (safe inside reactive computeds).
     */
    getSubmitEvaluation() {
        const evaluationVersion = this._evaluationVersion.value;
        const explanationsEntries = this._explanations.value;
        const refreshVersion = this._explanationRefreshVersion.value;
        const pending = this._pendingSubmitEvaluation;
        this._pendingSubmitEvaluation = null;
        if (pending
            && pending.evaluationVersion === evaluationVersion
            && pending.explanations === explanationsEntries
            && pending.refreshVersion === refreshVersion) {
            return pending.snapshot;
        }
        const timestamp = this.nowISO();
        const result = this.evaluateResultForTrigger('submit', timestamp);
        const report = buildValidationReportEnvelope(this.collectResponseValidationResults(result, 'submit'), timestamp, this.definition.url, this.definition.version);
        const evaluated = {
            fields: this.collectEvaluatedFields(),
            report,
        };
        const explanations = (this._hasWarningExplanations || (result.explanationFindings?.length ?? 0) > 0)
            ? freezeSourceMetadata(warningReview(result, explanationsEntries))
            : this._explanationState.value;
        return { evaluated, explanations };
    }
    getResponse(meta) {
        return this.getResponseSnapshot(meta).response;
    }
    /** Capture response data and its requested validation report with one clock. */
    getResponseSnapshot(meta, validationProfile) {
        return this.captureSnapshotInternal(meta, validationProfile, false).snapshot;
    }
    /**
     * Evaluate Submit once at the current clock and either emit the assembled candidate or return
     * an in-progress snapshot with `pendingExplanationStamps: true` when selected explanations lack stamps.
     */
    captureSubmitSnapshot(meta) {
        return this.captureSnapshotInternal({ ...meta, profile: 'on-submit' }, 'on-submit', true);
    }
    captureSnapshotInternal(meta, validationProfile, allowPendingExplanationStamps) {
        this.assertNoRemovedModeOption(meta, 'getResponse');
        if (meta?.subject && (this._responseSubject || this.definition.subject || 'keys' in meta.subject)) {
            throw new Error('Supply subject identity through the responseSubject constructor option');
        }
        // A refused subject has no Core id; its Response would be schema-invalid, so none is emitted.
        const subjectRefusal = this.subjectRefusal();
        if (subjectRefusal) {
            throw new Error(`Response subject refused: ${subjectRefusal.path}: ${subjectRefusal.message}`);
        }
        const profile = meta?.profile ?? 'live';
        const responseTrigger = this._validationProfileResolver.resolve(profile);
        const trigger = this._validationProfileResolver.resolve(validationProfile ?? profile);
        const timestamp = this.nowISO();
        let instances;
        let changedInstance;
        if (responseTrigger === 'submit' && trigger === 'submit') {
            const hasResponseInstances = Object.values(this.definition.instances ?? {}).some(instance => Boolean(instance.response));
            if ((hasResponseInstances || this._explanations.value.length > 0) && meta?.authoredSignatures?.length) {
                throw new Error('Capture the unsigned Response candidate before attaching signatures');
            }
            for (const [name, instance] of Object.entries(this.definition.instances ?? {})) {
                if (!instance.response)
                    continue;
                instances ?? (instances = { ...this.instanceData });
                const delivery = this._responseInstanceResolutions[name];
                if (!delivery)
                    continue;
                if (!deepEqual(delivery.value, instances[name])) {
                    changedInstance ?? (changedInstance = name);
                    continue;
                }
                // Use the delivered value when evaluating a potential signing candidate.
                instances[name] = delivery.value;
            }
        }
        const responseResult = this.evaluateResultForTrigger(responseTrigger, timestamp, { instances });
        const data = responseTrigger === 'submit'
            ? cloneValue(responseResult.data)
            : this.draftResponseData(responseResult);
        const validationResult = trigger === 'disabled'
            ? null
            : trigger === responseTrigger
                ? responseResult
                : this.evaluateResultForTrigger(trigger, timestamp);
        const submitSubjectRefusal = responseTrigger === 'submit'
            ? this.subjectRefusal(responseResult)
            : trigger === 'submit'
                ? this.subjectRefusal(validationResult)
                : undefined;
        if (submitSubjectRefusal) {
            throw new Error(`Response subject refused: ${submitSubjectRefusal.path}: ${submitSubjectRefusal.message}`);
        }
        const report = trigger === 'disabled' ? null : buildValidationReportEnvelope(this.collectResponseValidationResults(validationResult, trigger), timestamp, this.definition.url, this.definition.version);
        const submitEvalResult = responseTrigger === 'submit'
            ? responseResult
            : trigger === 'submit'
                ? validationResult
                : null;
        let response = buildFormspecResponseEnvelope({
            definition: this.definition,
            data,
            report: responseTrigger === 'disabled' ? null : report,
            completionEligible: responseTrigger === 'submit' && trigger === 'submit',
            timestamp,
            displayedIssuer: this.getDisplayedIssuerPin(),
            displayedLocale: this.getDisplayedLocalePin(),
            subject: cloneValue(this._responseSubject ?? meta?.subject),
            meta,
        });
        const draftEntries = this._explanations.value;
        let pendingExplanationStamps = false;
        let pendingExplanationReview = null;
        if (response.status === 'completed') {
            let saved;
            if (draftEntries.length) {
                const entries = responseResult.candidateExplanations;
                if (!entries)
                    throw new Error('Submit evaluation did not assemble the warning explanations');
                saved = entries.filter(isStamped);
                if (saved.length !== entries.length) {
                    if (!allowPendingExplanationStamps) {
                        throw new Error('Save pending warning answers and load their server stamps before emitting this Response');
                    }
                    pendingExplanationStamps = true;
                    pendingExplanationReview = warningReview(responseResult, draftEntries);
                    if (trigger === 'submit' && report) {
                        this._pendingSubmitEvaluation = {
                            evaluationVersion: this._evaluationVersion.value,
                            explanations: draftEntries,
                            refreshVersion: this._explanationRefreshVersion.value + 1,
                            snapshot: {
                                evaluated: { fields: this.collectEvaluatedFields(), report },
                                explanations: freezeSourceMetadata(pendingExplanationReview),
                            },
                        };
                    }
                    this.refreshExplanationState(pendingExplanationReview);
                    response = buildFormspecResponseEnvelope({
                        definition: this.definition,
                        data: this.draftResponseData(responseResult),
                        report: null,
                        completionEligible: false,
                        timestamp,
                        displayedIssuer: this.getDisplayedIssuerPin(),
                        displayedLocale: this.getDisplayedLocalePin(),
                        subject: cloneValue(this._responseSubject ?? meta?.subject),
                        meta,
                    });
                    const stampedDraft = draftEntries.filter(isStamped);
                    if (stampedDraft.length)
                        response.explanations = cloneValue(stampedDraft);
                }
            }
            if (!pendingExplanationStamps && (instances || draftEntries.length)) {
                if (instances && changedInstance !== undefined) {
                    throw new Error(`Response instance '${changedInstance}' changed after resolution`);
                }
                if (draftEntries.length) {
                    response.explanations = cloneValue(draftEntries);
                }
                response = wasmAssembleCandidate(this.definition, response, this._responseInstanceResolutions, draftEntries.length ? { candidateExplanations: saved ?? [] } : null);
            }
        }
        else {
            if (draftEntries.length) {
                const saved = draftEntries.filter(isStamped);
                if (saved.length)
                    response.explanations = cloneValue(saved);
            }
        }
        if (submitEvalResult
            && (this._hasWarningExplanations
                || (submitEvalResult.explanationFindings?.length ?? 0) > 0
                || this.getHeldNonRelevantPaths().length > 0)
            && !pendingExplanationStamps) {
            // Seed the fresh Submit evaluation into warning controls so Submit never triggers a second
            // Submit evaluation and clock-only expiry/expansion immediately reopens accepted groups.
            const reviewed = warningReview(submitEvalResult, draftEntries);
            if (trigger === 'submit' && report) {
                this._pendingSubmitEvaluation = {
                    evaluationVersion: this._evaluationVersion.value,
                    explanations: draftEntries,
                    refreshVersion: this._explanationRefreshVersion.value + 1,
                    snapshot: {
                        evaluated: { fields: this.collectEvaluatedFields(), report },
                        explanations: freezeSourceMetadata(reviewed),
                    },
                };
            }
            this.refreshExplanationState(reviewed);
        }
        else if (trigger === 'submit' && submitEvalResult && report && !pendingExplanationReview) {
            // Seed the fresh Submit evaluation when no explanation refresh ran so post-Submit listeners
            // reuse this exact Submit pass without a second clock read or WASM evaluation.
            this._pendingSubmitEvaluation = {
                evaluationVersion: this._evaluationVersion.value,
                explanations: draftEntries,
                refreshVersion: this._explanationRefreshVersion.value,
                snapshot: {
                    evaluated: { fields: this.collectEvaluatedFields(), report },
                    explanations: this._explanationState.value,
                },
            };
        }
        return { snapshot: { response, validationReport: report }, pendingExplanationStamps };
    }
    draftResponseData(result) {
        const data = cloneValue(result.data);
        for (const path of [...this._pendingCreationPaths, ...this._failedSeedPaths]) {
            if (!this.repeats[path])
                continue;
            const parentPath = parentPathOf(path);
            const parent = getNestedValue(data, parentPath);
            if (isJsonRecord(parent)) {
                delete parent[path.slice(parentPath ? parentPath.length + 1 : 0)];
            }
        }
        return data;
    }
    getDiagnosticsSnapshot(options = { profile: 'live' }) {
        this.assertValidationReportOptions(options, 'getDiagnosticsSnapshot');
        const trigger = this._validationProfileResolver.resolve(options.profile ?? 'live');
        const validation = trigger === 'disabled'
            ? { report: null, diagnostics: (this._fullResult?.diagnostics ?? []).map((diagnostic) => ({ ...diagnostic })) }
            : this.produceValidation(trigger);
        const values = {};
        const mips = {};
        const repeats = {};
        for (const [path, repeatSignal] of Object.entries(this.repeats)) {
            repeats[path] = repeatSignal.value;
        }
        for (const [path, signalRef] of Object.entries(this.signals)) {
            values[path] = (cloneValue(signalRef.value) ?? null);
            mips[path] = {
                relevant: this.relevantSignals[path]?.value ?? true,
                required: this.requiredSignals[path]?.value ?? false,
                readonly: this.readonlySignals[path]?.value ?? false,
                error: this.errorSignals[path]?.value ?? null,
            };
        }
        const timestamp = this.nowISO();
        return {
            definition: {
                url: this.definition.url,
                version: this.definition.version,
                title: this.definition.title,
            },
            timestamp,
            structureVersion: this.structureVersion.value,
            repeats,
            values,
            mips,
            validation: validation.report,
            evaluationDiagnostics: [...this._creationDiagnostics.map(diagnostic => ({ ...diagnostic })), ...validation.diagnostics],
            runtimeContext: {
                now: timestamp,
                locale: this._runtimeContext.locale,
                timeZone: this._runtimeContext.timeZone,
                seed: this._runtimeContext.seed,
            },
        };
    }
    applyReplayEvent(event) {
        try {
            switch (event.type) {
                case 'setValue':
                    this.setValue(event.path, event.value);
                    return { ok: true, event };
                case 'addRepeatInstance':
                    return { ok: true, event, output: this.addRepeatInstance(event.path) };
                case 'removeRepeatInstance':
                    this.removeRepeatInstance(event.path, event.index);
                    return { ok: true, event };
                case 'evaluateShape':
                    return { ok: true, event, output: this.evaluateShape(event.shapeId) };
                case 'getValidationReport':
                    this.assertNoRemovedModeOption(event, 'getValidationReport replay event');
                    return { ok: true, event, output: this.getValidationReport({ profile: event.profile }) };
                case 'getResponse':
                    this.assertNoRemovedModeOption(event, 'getResponse replay event');
                    return { ok: true, event, output: this.getResponse({ profile: event.profile }) };
                default: {
                    return assertNeverReplayEvent(event);
                }
            }
        }
        catch (error) {
            return {
                ok: false,
                event,
                error: error instanceof Error ? error.message : String(error),
            };
        }
    }
    replay(events, options) {
        const results = [];
        const errors = [];
        let applied = 0;
        for (let index = 0; index < events.length; index += 1) {
            const result = this.applyReplayEvent(events[index]);
            results.push(result);
            if (result.ok) {
                applied += 1;
                continue;
            }
            errors.push({
                index,
                event: events[index],
                error: result.error ?? 'Unknown replay error',
            });
            if (options?.stopOnError) {
                break;
            }
        }
        return { applied, results, errors };
    }
    getDefinition() {
        return this.definition;
    }
    setLabelContext(context) {
        this._labelContextSignal.value = context;
    }
    /** Definition label for the active label context (no Locale, no `{{}}`); reactive to `setLabelContext`. */
    getLabel(item) {
        const context = this._labelContextSignal.value;
        if (context && item.labels?.[context]) {
            return item.labels[context];
        }
        return item.label;
    }
    /**
     * Reactive label a respondent sees for the Item at instance `path` — field, display, or group (a repeat row
     * path such as `jobs[0]` names its group). Same cascade as `FieldViewModel.label` (Locale
     * `<key>.label@context` → `<key>.label` → `labels[context]` → inline), `{{}}` interpolated in the Item's
     * scope. `undefined` when no Item has that path.
     */
    getItemLabelSignal(path) {
        const fieldVM = this._fieldViewModels[path];
        if (fieldVM) {
            return fieldVM.label;
        }
        const cached = this._itemLabelSignals.get(path);
        if (cached) {
            return cached;
        }
        const item = path ? this._groupItems.get(path) ?? this._groupItems.get(toBasePath(path)) : undefined;
        if (!item) {
            return undefined;
        }
        const label = this._rx.computed(() => resolveItemLabel({
            localeStore: this._localeStore,
            itemKey: item.key,
            inlineLabel: item.label,
            labels: item.labels,
            context: this._labelContextSignal.value,
            interpolate: (template) => this._interpolate(template, path),
        }).value);
        this._itemLabelSignals.set(path, label);
        return label;
    }
    /**
     * Reactive hint a respondent sees for the Item at instance `path` — field, display, or group. Same
     * cascade as `FieldViewModel.hint` (Locale `<key>.hint@context` → `<key>.hint` → inline `hint`; no
     * Definition-side context step), `{{}}` interpolated in the Item's scope. `null` when no source has
     * one; `undefined` when no Item has that path.
     */
    getItemHintSignal(path) {
        return this.itemHelpTextSignal(path, 'hint');
    }
    /** {@link FormEngine.getItemHintSignal} for the Item's `description`. */
    getItemDescriptionSignal(path) {
        return this.itemHelpTextSignal(path, 'description');
    }
    itemHelpTextSignal(path, property) {
        const fieldVM = this._fieldViewModels[path];
        if (fieldVM) {
            return property === 'hint' ? fieldVM.hint : fieldVM.description;
        }
        const key = `${property}:${path}`;
        const cached = this._itemHelpTextSignals.get(key);
        if (cached) {
            return cached;
        }
        const item = path ? this._groupItems.get(path) ?? this._groupItems.get(toBasePath(path)) : undefined;
        if (!item) {
            return undefined;
        }
        const resolved = this._rx.computed(() => resolveItemHelpText({
            localeStore: this._localeStore,
            itemKey: item.key,
            property,
            inlineText: item[property],
            context: this._labelContextSignal.value,
            interpolate: (template) => this._interpolate(template, path),
        }).value);
        this._itemHelpTextSignals.set(key, resolved);
        return resolved;
    }
    loadLocale(doc) {
        this._localeStore.loadLocale(doc);
    }
    setLocale(code) {
        this._localeStore.setLocale(code);
    }
    getActiveLocale() {
        return this._localeStore.activeLocale.value;
    }
    getAvailableLocales() {
        return this._localeStore.getAvailableLocales();
    }
    getLocaleDirection() {
        return this._localeStore.direction.value;
    }
    getFieldVM(path) {
        return this._fieldViewModels[path];
    }
    resolveValidationMessage(result) {
        return this._fieldViewModels[result.path]?.resolveMessage(result) ?? result.message;
    }
    getFormVM() {
        return this._formViewModel;
    }
    resolveLocaleString(key, fallback, itemPath = '') {
        const localized = this._localeStore.lookupKey(key);
        if (localized !== null) {
            return this._interpolate(localized, itemPath);
        }
        return fallback;
    }
    /**
     * Raw Locale string for `key`, or `null` when no loaded document (through the fallback cascade, §4)
     * carries it. Unlike {@link resolveLocaleString}, this never runs `{{}}` through FEL — for chrome
     * strings (Locale §3.1.10 `$ui.<ChromeStringKey>`), whose `{{$param}}` placeholders are renderer-
     * supplied literals (`$label`, `$index`, ...), not form-scope FEL.
     */
    lookupLocaleString(key) {
        return this._localeStore.lookupKey(key);
    }
    injectExternalValidation(results) {
        this._externalValidation.splice(0, this._externalValidation.length, ...results.map((result) => makeValidationResult({
            path: result.path,
            severity: result.severity,
            constraintKind: 'constraint',
            code: result.code,
            message: result.message,
            source: (result.source ?? 'external'),
        })));
        this._evaluate();
    }
    clearExternalValidation(path) {
        if (!path) {
            this._externalValidation.splice(0, this._externalValidation.length);
        }
        else {
            const base = toBasePath(path);
            for (let index = this._externalValidation.length - 1; index >= 0; index -= 1) {
                if (toBasePath(this._externalValidation[index].path) === base) {
                    this._externalValidation.splice(index, 1);
                }
            }
        }
        this._evaluate();
    }
    dispose() {
        this._disposed = true;
        this._instanceSourceAbort.abort();
        this._remoteOptionsAbort.abort();
        // The only owned WASM allocation is the resident FEL context; signals need no teardown.
        this._felContext?.handle.free();
        this._felContext = null;
    }
    registerExtensionFunction(name, registration) {
        this._extensionFunctions.register(name, registration);
        this._evaluate();
    }
    registerExtensionConstraint(name, registration) {
        this._extensionConstraints.register(name, registration);
        this._evaluate();
    }
    setRegistryEntries(entries) {
        this._registryEntries.clear();
        for (const entry of entries) {
            if (entry?.name) {
                this._registryEntries.set(entry.name, entry);
            }
        }
        this._registryDocuments = [{ entries }];
        this._evaluate();
    }
    migrateResponse(responseData, fromVersion) {
        return migrateResponseData(this.definition, responseData, fromVersion, {
            nowIso: this.nowISO(),
        });
    }
    nowISO() {
        return this._runtimeContext.nowProvider().toISOString();
    }
    seedResolvedOptions(input) {
        const normalizeList = (entries) => entries.map((entry) => (typeof entry === 'string'
            ? { value: entry, label: entry }
            : {
                value: String(entry.value),
                label: String(entry.label),
                ...(entry.keywords && entry.keywords.length > 0 ? { keywords: [...entry.keywords] } : {}),
                ...(entry['x-generation'] ? { 'x-generation': entry['x-generation'] } : {}),
            }));
        for (const [name, entries] of Object.entries(input.optionSets ?? {})) {
            this._resolvedOptionSets[name] = normalizeList(entries);
        }
        for (const [uri, entries] of Object.entries(input.uris ?? {})) {
            this._resolvedOptionUris[uri] = normalizeList(entries);
        }
    }
    remoteOptionSetEntry(name) {
        if (!name)
            return null;
        const set = this.definition.optionSets?.[name];
        if (!set || Array.isArray(set) || typeof set !== 'object')
            return null;
        const source = set.source;
        if (typeof source !== 'string' || source.length === 0)
            return null;
        const valueField = typeof set.valueField === 'string'
            ? set.valueField
            : undefined;
        const labelField = typeof set.labelField === 'string'
            ? set.labelField
            : undefined;
        return { source, valueField, labelField };
    }
    initializeOptionSignals() {
        const resolvedDef = resolveOptionSetsOnDefinition(this.definition);
        const visit = (authoredItems, resolvedItems, prefix = '') => {
            for (let index = 0; index < authoredItems.length; index += 1) {
                const authored = authoredItems[index];
                const resolved = resolvedItems[index] ?? authored;
                const path = prefix ? `${prefix}.${authored.key}` : authored.key;
                if (authored.type === 'field') {
                    const authoredOptions = authored.options;
                    const remoteSet = this.remoteOptionSetEntry(authored.optionSet);
                    let options;
                    if (remoteSet && authored.optionSet) {
                        const supplied = this._resolvedOptionSets[authored.optionSet]
                            ?? this._resolvedOptionUris[remoteSet.source];
                        options = supplied ? cloneValue(supplied) : [];
                    }
                    else if (!authored.optionSet && typeof authoredOptions === 'string' && authoredOptions.length > 0) {
                        const supplied = this._resolvedOptionUris[authoredOptions];
                        options = supplied ? cloneValue(supplied) : [];
                    }
                    else if (Array.isArray(resolved.options)) {
                        options = resolved.options.map((option) => {
                            const base = {
                                value: String(option.value),
                                label: String(option.label),
                                ...(option['x-generation']
                                    ? { 'x-generation': option['x-generation'] }
                                    : {}),
                            };
                            if (Array.isArray(option.keywords) && option.keywords.length > 0) {
                                const keywords = option.keywords
                                    .map((k) => String(k))
                                    .filter((s) => s.length > 0);
                                if (keywords.length > 0)
                                    return { ...base, keywords };
                            }
                            return base;
                        });
                    }
                    else {
                        options = [];
                    }
                    this.optionSignals[path] = this._rx.signal(options);
                    this.optionStateSignals[path] = this._rx.signal({ loading: false, error: null });
                }
                if (authored.children) {
                    visit(authored.children, resolved.children ?? [], path);
                }
            }
        };
        // Resolve a display-only copy; evaluation always receives the authored Definition.
        visit(this.definition.items, resolvedDef.items);
    }
    initializeInstances(loadExternalSources) {
        const instances = this.definition.instances;
        if (!instances) {
            return;
        }
        for (const [name, instance] of Object.entries(instances)) {
            const delivery = instance.response && this._responseInstanceResolutions[name];
            if (delivery) {
                this.instanceData[name] = cloneValue(delivery.value);
                continue;
            }
            if (instance.data !== undefined) {
                const seedData = cloneValue(instance.data);
                this.validateInstanceSchema(name, seedData);
                this.instanceData[name] = seedData;
            }
            if (loadExternalSources)
                this.initializeInstanceSource(name, instance);
        }
    }
    /**
     * The HTTP(S) URL an instance `source` names, or null when it names something the engine does not fetch —
     * a host-provided scheme such as `formspec-fn:`, or a relative reference with no page to resolve it.
     * On a page, a relative reference resolves against `document.baseURI` like any other relative reference,
     * so `./data/claimant.json` beside a Definition works under whatever path the site is served from.
     * Elsewhere (a server, a test) an absolute URL or a root path is passed through as written.
     */
    static resolveInstanceSource(source) {
        const base = typeof document !== 'undefined' ? document.baseURI : undefined;
        if (base) {
            try {
                const url = new URL(source, base);
                return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
            }
            catch {
                return null;
            }
        }
        return /^https?:\/\//i.test(source) || source.startsWith('/') ? source : null;
    }
    initializeInstanceSource(name, instance) {
        if (!instance.source && !instance.response)
            return;
        const resolver = this._instanceSourceResolver;
        if (instance.response && !resolver) {
            this._instanceSourceOutcomes[name] = { status: 'unavailable', reason: 'Response instance requires a resolver' };
            return;
        }
        const source = instance.source
            ? (resolver ? instance.source : FormEngine.resolveInstanceSource(instance.source))
            : null;
        if (instance.source && !source) {
            this._instanceSourceOutcomes[name] = { status: 'unavailable', reason: 'Unsupported source' };
            return;
        }
        if (!resolver && source && instance.static && FormEngine.instanceSourceCache.has(source)) {
            try {
                const cached = FormEngine.instanceSourceCache.get(source);
                this.validateInstanceSchema(name, cached);
                this.instanceData[name] = cloneValue(cached);
                this._instanceSourceOutcomes[name] = { status: 'loaded' };
            }
            catch (error) {
                this._instanceSourceOutcomes[name] = { status: 'unavailable', reason: sourceErrorMessage(error) };
            }
            return;
        }
        this._pendingInstanceSources.add(name);
        const signal = this._instanceSourceAbort.signal;
        const request = freezeSourceMetadata(cloneValue({
            instanceName: name,
            ...(instance.source ? { source: instance.source } : {}),
            ...(instance.response ? { response: instance.response } : {}),
            ...(this._responseSubject ? { subject: this._responseSubject } : {}),
            definition: { url: this.definition.url, version: this.definition.version },
            ...(instance.schema ? { schema: instance.schema } : {}),
            static: instance.static === true, readonly: instance.readonly !== false,
        }));
        const task = new Promise((settle) => {
            const abort = () => {
                this._instanceSourceOutcomes[name] = { status: 'aborted' };
                this._pendingInstanceSources.delete(name);
                settle();
            };
            signal.addEventListener('abort', abort, { once: true });
            let installed = false;
            let loadedOutcome = { status: 'loaded' };
            let previous;
            let hadPrevious = false;
            let previousDelivery;
            let hadPreviousDelivery = false;
            let previousNewer;
            let hadPreviousNewer = false;
            Promise.resolve().then(async () => {
                if (signal.aborted || this.hasSubjectRefusal())
                    return;
                let payload;
                let responseDelivery;
                let responseNewer;
                if (resolver) {
                    const result = readSourceResult(await resolver(request, Object.freeze({ signal })));
                    if (this._disposed)
                        return;
                    if (result.status === 'unavailable') {
                        this._instanceSourceOutcomes[name] = result;
                        return;
                    }
                    payload = result.value;
                    const allowNonObjectPayload = Boolean(instance.response && (result.none === true || instance.response.cardinality === 'latest-per-subject'));
                    if (instance.schema && !allowNonObjectPayload && !isJsonRecord(payload)) {
                        throw new Error(`Instance '${name}' schema requires an object`);
                    }
                    loadedOutcome = {
                        status: 'loaded',
                        ...(result.records !== undefined ? { records: result.records } : {}),
                        ...(result.valueDigest !== undefined ? { valueDigest: result.valueDigest } : {}),
                        ...(result.none !== undefined ? { none: result.none } : {}),
                        ...(result.pinned !== undefined ? { pinned: result.pinned } : {}),
                        ...(result.mapping !== undefined ? { mapping: result.mapping } : {}),
                        ...(result.newer !== undefined ? { newer: result.newer } : {}),
                    };
                    if (instance.response
                        && result.records !== undefined
                        && result.valueDigest !== undefined
                        && result.none !== undefined) {
                        responseDelivery = {
                            value: cloneValue(payload),
                            records: cloneValue([...result.records]),
                            valueDigest: result.valueDigest,
                            none: result.none,
                            pinned: result.pinned ?? (instance.response.pin === 'at-open'),
                            ...(result.mapping ? { mapping: cloneValue(result.mapping) } : {}),
                        };
                        responseNewer = result.newer ? cloneValue(result.newer) : undefined;
                    }
                }
                else {
                    const response = await fetch(source, { signal });
                    if (!response.ok)
                        throw new Error(`Instance source fetch failed (${response.status})`);
                    payload = parseJsonExact(await response.text());
                }
                if (this._disposed)
                    return;
                this.validateInstanceSchema(name, payload);
                const nextValue = cloneValue(payload);
                hadPrevious = Object.prototype.hasOwnProperty.call(this.instanceData, name);
                previous = this.instanceData[name];
                hadPreviousDelivery = Object.prototype.hasOwnProperty.call(this._responseInstanceResolutions, name);
                previousDelivery = this._responseInstanceResolutions[name];
                hadPreviousNewer = Object.prototype.hasOwnProperty.call(this._responseInstanceNewer, name);
                previousNewer = this._responseInstanceNewer[name];
                Object.defineProperty(this.instanceData, name, { value: nextValue, enumerable: true, writable: true, configurable: true });
                if (responseDelivery) {
                    this._responseInstanceResolutions[name] = responseDelivery;
                }
                if (responseNewer) {
                    this._responseInstanceNewer[name] = responseNewer;
                }
                else if (instance.response) {
                    delete this._responseInstanceNewer[name];
                }
                installed = true;
                this.instanceVersion.value += 1;
            }).catch((error) => {
                if (this._disposed)
                    return;
                this._instanceSourceOutcomes[name] = { status: 'unavailable', reason: sourceErrorMessage(error) };
                try {
                    console.error(`Failed to load instance source '${name}':`, error);
                }
                catch { /* Diagnostics must not prevent settlement. */ }
            }).then(() => {
                // Always release waits, even when reactive seeding or evaluation unexpectedly fails.
                signal.removeEventListener('abort', abort);
                try {
                    if (this._disposed)
                        return;
                    this._pendingInstanceSources.delete(name);
                    const data = this._pendingCreationPaths.size > 0
                        ? this.createResponseData(this._refusedInput ?? this.editingData(), [...this._pendingCreationPaths])
                        : undefined;
                    this._evaluate(undefined, false, data);
                    if (installed) {
                        if (!resolver && source && instance.static)
                            FormEngine.instanceSourceCache.set(source, cloneValue(this.instanceData[name]));
                        this._instanceSourceOutcomes[name] = loadedOutcome;
                    }
                }
                catch (error) {
                    if (installed) {
                        if (hadPrevious)
                            Object.defineProperty(this.instanceData, name, { value: previous, enumerable: true, writable: true, configurable: true });
                        else
                            delete this.instanceData[name];
                        if (hadPreviousDelivery && previousDelivery)
                            this._responseInstanceResolutions[name] = previousDelivery;
                        else
                            delete this._responseInstanceResolutions[name];
                        if (hadPreviousNewer && previousNewer)
                            this._responseInstanceNewer[name] = previousNewer;
                        else
                            delete this._responseInstanceNewer[name];
                        this.instanceVersion.value += 1;
                    }
                    this._instanceSourceOutcomes[name] = { status: 'failed', reason: sourceErrorMessage(error) };
                    // Primary seeding may have partially applied; this engine must be replaced.
                    this.dispose();
                }
                finally {
                    this._pendingInstanceSources.delete(name);
                    settle();
                }
            });
        });
        this._instanceSourceTasks.push(task);
    }
    initializeBindConfigs(items, prefix = '') {
        for (const item of items) {
            const path = prefix ? `${prefix}.${item.key}` : item.key;
            this._groupItems.set(path, item);
            if (item.type === 'field') {
                this._fieldDataTypes[path] = item.dataType;
            }
            if (item.children) {
                this.initializeBindConfigs(item.children, path);
            }
        }
        for (const bind of this.definition.binds ?? []) {
            // Core §4.3.3 / Rust BindTargets: only `[*]` is stripped; a concrete `[n]` names no Item.
            const path = bind.path.replace(/\[\*\]/g, '');
            this._bindConfigs[path] = { ...this._bindConfigs[path], ...bind, path };
            if (bind.calculate) {
                this._calculatedFields.add(path);
            }
        }
        for (const shape of this.definition.shapes ?? []) {
            if (shape.id) {
                this._shapeTiming.set(shape.id, (shape.timing ?? 'continuous'));
                if (!this.shapeResults[shape.id]) {
                    this.shapeResults[shape.id] = this._rx.signal([]);
                }
            }
        }
        for (const variableDef of this._variableDefs) {
            const key = `${variableDef.scope ?? '#'}:${variableDef.name}`;
            this.variableSignals[key] = this._rx.signal(null);
            const existing = this._variableSignalKeys.get(variableDef.name) ?? [];
            existing.push(key);
            this._variableSignalKeys.set(variableDef.name, existing);
        }
    }
    /**
     * Core §4.3.3 / §3.10.1: a Bind path resolves to an Item, so one naming an instance (`instances.<name>…`,
     * `@instance('<name>')…`) is a definition error. Instance data is host-written (`setInstanceValue`).
     */
    rejectInstancePathBinds() {
        for (const bind of this.definition.binds ?? []) {
            if (this.instanceTargetUnlessItem(bind.path, bind.path.replace(/\[\*\]/g, ''))) {
                throw new Error(`Bind path '${bind.path}' names an instance, not an Item (Core §4.3.3); `
                    + 'write instance data with setInstanceValue');
            }
        }
    }
    /** `instances` is a legal Item key, so a path whose `itemPath` names an Item is that Item, never an instance target. */
    instanceTargetUnlessItem(path, itemPath) {
        return this._groupItems.has(itemPath) ? null : parseInstanceTarget(path);
    }
    registerItems(items, prefix = '') {
        var _a, _b, _c, _d, _e, _f, _g, _h;
        for (const item of items) {
            const path = prefix ? `${prefix}.${item.key}` : item.key;
            this._groupItems.set(path, item);
            (_a = this.relevantSignals)[path] ?? (_a[path] = this._rx.signal(true));
            (_b = this.requiredSignals)[path] ?? (_b[path] = this._rx.signal(false));
            (_c = this.readonlySignals)[path] ?? (_c[path] = this._rx.signal(false));
            (_d = this.validationResults)[path] ?? (_d[path] = this._rx.signal([]));
            (_e = this.writeSources)[path] ?? (_e[path] = this._rx.signal(null));
            (_f = this.errorSignals)[path] ?? (_f[path] = this._rx.signal(null));
            if (item.type === 'field') {
                this._fieldItems.set(toBasePath(path), item);
                (_g = this.signals)[path] ?? (_g[path] = this._rx.signal(null));
                this._createFieldVM(path, item);
                if (item.children) {
                    this.registerItems(item.children, path);
                }
                continue;
            }
            if (item.type === 'display') {
                this._displaySignalPaths.add(path);
                if (this._bindConfigs[toBasePath(path)]?.calculate) {
                    (_h = this.signals)[path] ?? (_h[path] = this._rx.signal(null));
                }
                continue;
            }
            if (item.repeatable) {
                this.repeats[path] = this._rx.signal(0);
            }
            else {
                this.registerItems(item.children ?? [], path);
            }
        }
    }
    initializeRemoteOptions() {
        const pathsByOptionSet = new Map();
        const pathsByUri = new Map();
        const collect = (items, prefix = '') => {
            for (const item of items) {
                const path = prefix ? `${prefix}.${item.key}` : item.key;
                if (item.type === 'field') {
                    const rawOptions = item.options;
                    const declaredSet = item.optionSet && this.definition.optionSets?.[item.optionSet];
                    if (declaredSet && item.optionSet) {
                        if (this.remoteOptionSetEntry(item.optionSet)) {
                            const list = pathsByOptionSet.get(item.optionSet) ?? [];
                            list.push(path);
                            pathsByOptionSet.set(item.optionSet, list);
                        }
                    }
                    else if (!item.optionSet && typeof rawOptions === 'string' && rawOptions.length > 0) {
                        const list = pathsByUri.get(rawOptions) ?? [];
                        list.push(path);
                        pathsByUri.set(rawOptions, list);
                    }
                }
                if (item.children) {
                    collect(item.children, path);
                }
            }
        };
        collect(this.definition.items);
        const signal = this._remoteOptionsAbort.signal;
        const setPathsState = (paths, nextState) => {
            for (const path of paths) {
                const state = this.optionStateSignals[path] ?? this._rx.signal({ loading: false, error: null });
                this.optionStateSignals[path] = state;
                state.value = nextState;
            }
        };
        const setPathsOptions = (paths, options) => {
            for (const path of paths) {
                this.optionSignals[path] = this.optionSignals[path] ?? this._rx.signal([]);
                this.optionSignals[path].value = cloneValue(options);
            }
        };
        // 1. URL-backed top-level optionSets (Core §4.6), including sets referenced only by a Summary.
        for (const name of Object.keys(this.definition.optionSets ?? {})) {
            const remoteSet = this.remoteOptionSetEntry(name);
            if (!remoteSet)
                continue;
            const paths = pathsByOptionSet.get(name) ?? [];
            if (Object.prototype.hasOwnProperty.call(this._resolvedOptionSets, name)) {
                setPathsOptions(paths, this._resolvedOptionSets[name]);
                continue;
            }
            if (Object.prototype.hasOwnProperty.call(this._resolvedOptionUris, remoteSet.source)) {
                this._resolvedOptionSets[name] = cloneValue(this._resolvedOptionUris[remoteSet.source]);
                setPathsOptions(paths, this._resolvedOptionSets[name]);
                continue;
            }
            const fetchUrl = FormEngine.resolveInstanceSource(remoteSet.source);
            if (!fetchUrl) {
                setPathsState(paths, { loading: false, error: 'Unsupported remote options source' });
                continue;
            }
            setPathsState(paths, { loading: true, error: null });
            const task = fetch(fetchUrl, { signal })
                .then((response) => {
                if (!response.ok) {
                    throw new Error(`Remote options fetch failed (${response.status})`);
                }
                return response.json();
            })
                .then((payload) => {
                if (this._disposed)
                    return;
                const options = normalizeRemoteOptions(payload, {
                    valueField: remoteSet.valueField,
                    labelField: remoteSet.labelField,
                });
                this._resolvedOptionSets[name] = cloneValue(options);
                this._resolvedOptionUris[remoteSet.source] = cloneValue(options);
                setPathsOptions(paths, options);
                setPathsState(paths, { loading: false, error: null });
                this._evaluate();
            })
                .catch((error) => {
                if (this._disposed)
                    return;
                setPathsState(paths, {
                    loading: false,
                    error: error instanceof Error ? error.message : String(error),
                });
            });
            this._remoteOptionsTasks.push(task);
        }
        // 2. URI-string Item.options (Core §4.2.3).
        for (const [uri, paths] of pathsByUri.entries()) {
            if (Object.prototype.hasOwnProperty.call(this._resolvedOptionUris, uri)) {
                setPathsOptions(paths, this._resolvedOptionUris[uri]);
                continue;
            }
            const fetchUrl = FormEngine.resolveInstanceSource(uri);
            if (!fetchUrl) {
                setPathsState(paths, { loading: false, error: 'Unsupported remote options source' });
                continue;
            }
            setPathsState(paths, { loading: true, error: null });
            const task = fetch(fetchUrl, { signal })
                .then((response) => {
                if (!response.ok) {
                    throw new Error(`Remote options fetch failed (${response.status})`);
                }
                return response.json();
            })
                .then((payload) => {
                if (this._disposed)
                    return;
                const options = normalizeRemoteOptions(payload);
                this._resolvedOptionUris[uri] = cloneValue(options);
                setPathsOptions(paths, options);
                setPathsState(paths, { loading: false, error: null });
                this._evaluate();
            })
                .catch((error) => {
                if (this._disposed)
                    return;
                setPathsState(paths, {
                    loading: false,
                    error: error instanceof Error ? error.message : String(error),
                });
            });
            this._remoteOptionsTasks.push(task);
        }
    }
    writeInstanceValue(instanceName, path, value) {
        const instance = this.definition.instances?.[instanceName];
        if (!instance) {
            throw new Error(`Unknown instance '${instanceName}'`);
        }
        if (instance.readonly !== false) {
            throw new Error(`Instance '${instanceName}' is readonly`);
        }
        let nextValue;
        if (!path) {
            nextValue = cloneValue(value);
        }
        else {
            nextValue = cloneValue(this.instanceData[instanceName] ?? {});
            setNestedPathValue(nextValue, path, cloneValue(value));
        }
        this.validateInstanceSchema(instanceName, nextValue);
        if (deepEqual(this.instanceData[instanceName], nextValue)) {
            return;
        }
        this.instanceData[instanceName] = nextValue;
        this.instanceVersion.value += 1;
    }
    validateInstanceSchema(instanceName, data) {
        const schema = this.definition.instances?.[instanceName]?.schema;
        validateInstanceDataAgainstSchema(instanceName, data, schema && typeof schema === 'object' ? schema : undefined);
    }
    /**
     * The locale FEL formats and reports: the host's runtime locale when it set one, else the Locale
     * document currently selected — so `setLocale('fr')` alone renders French dates, and the patterns
     * `dateFormats` carries always belong to the same locale the built-in rendering falls back to.
     */
    felLocale() {
        return this._runtimeContext.locale ?? (this._localeStore.activeLocale.value || undefined);
    }
    /**
     * WASM-resident FEL context for ad-hoc reads (compileExpression, Locale `{{}}`, derivation trace).
     *
     * The form-scope snapshot is loaded once per engine state: values, MIPs, and results change only through
     * `_evaluate` (evaluation version), rows through structure changes, instances through the instance
     * version. Reading those signals also re-runs a caller's computed whenever the snapshot would change.
     * Each read then names only its expression and Item path, so it costs the scope it resolves against
     * rather than the size of the form.
     */
    felContext() {
        // The Locale version is part of the key: a switch changes the date patterns the snapshot carries.
        const key = `${this._evaluationVersion.value}:${this.structureVersion.value}:${this.instanceVersion.value}:${this._localeStore.version.value}`;
        if (!this._felContext) {
            this._felContext = {
                key: '',
                handle: wasmCreateFelContext(felContextSchema(this._fieldDataTypes, this._bindConfigs, [...this._groupItems.keys()].filter(path => !path.includes('[')))),
            };
        }
        if (this._felContext.key !== key) {
            this._felContext.handle.load(JSON.stringify(felContextSnapshot({
                data: this._data,
                fullResult: this._fullResult,
                repeats: this.repeats,
                instanceData: this.instanceData,
                locale: this.felLocale(),
                dateFormats: this._localeStore.dateFormats() ?? undefined,
                meta: this._runtimeContext.meta,
                subjectKeys: this._responseSubject?.keys,
                registryDocuments: this._registryDocuments,
            })));
            this._felContext.key = key;
        }
        return this._felContext.handle;
    }
    relevanceBindPathCandidates(path) {
        const parts = splitIndexedPath(path);
        const candidates = [];
        let current = '';
        for (const part of parts) {
            current = current ? appendPath(current, part) : part;
            candidates.push(toBasePath(current));
        }
        return candidates;
    }
    findGoverningRelevanceBindPath(path) {
        const candidates = this.relevanceBindPathCandidates(path);
        for (const candidate of candidates) {
            if (this._bindConfigs[candidate]?.relevant && this.relevantSignals[candidate]?.value === false) {
                return candidate;
            }
        }
        for (const candidate of candidates.reverse()) {
            if (this._bindConfigs[candidate]?.relevant) {
                return candidate;
            }
        }
        return null;
    }
    expressionDependencies(expression, currentPath = '') {
        return [...this.collectExpressionDependencies(expression, currentPath, new Set())].sort();
    }
    collectExpressionDependencies(expression, currentPath, seenVariables) {
        const dependencies = new Set();
        try {
            for (const dependency of getFELDependencies(expression).fields
                .map(FormEngine.normalizeDependencyPath)
                .filter((dependency) => dependency.length > 0)) {
                dependencies.add(dependency);
            }
        }
        catch {
            // Static dependency extraction is best-effort; callers treat missing deps as no impact.
        }
        for (const variableDef of this.visibleVariableDefinitions(expression, currentPath)) {
            const scope = this.variableScopePath(variableDef.scope);
            const key = `${scope}:${variableDef.name}`;
            if (seenVariables.has(key)) {
                continue;
            }
            seenVariables.add(key);
            const variablePath = scope === '#' ? '' : scope;
            for (const dependency of this.collectExpressionDependencies(variableDef.expression, variablePath, seenVariables)) {
                dependencies.add(dependency);
            }
        }
        return dependencies;
    }
    variableScopePath(scope = '#') {
        if (scope === '#' || this._groupItems.has(scope))
            return scope;
        for (const [path, item] of this._groupItems) {
            if (!path.includes('[') && item.key === scope)
                return path;
        }
        return scope;
    }
    visibleVariableDefinitions(expression, currentPath) {
        let names;
        try {
            const analysis = analyzeFEL(expression);
            names = Array.isArray(analysis.variables) ? analysis.variables : [];
        }
        catch {
            return [];
        }
        const definitions = [];
        const scopes = ['#', ...getScopeAncestors(currentPath)];
        for (const name of names) {
            let visible;
            for (const scope of scopes) {
                for (const variableDef of this._variableDefs) {
                    if (variableDef.name === name && this.variableScopePath(variableDef.scope) === scope) {
                        visible = variableDef;
                    }
                }
            }
            if (visible) {
                definitions.push(visible);
            }
        }
        return definitions;
    }
    downstreamDependencyEdges() {
        const edges = new Map();
        const addEdges = (targetPath, expressions) => {
            const target = targetPath === '#' ? '#' : toBasePath(targetPath);
            for (const expression of expressions) {
                if (typeof expression !== 'string' || expression.length === 0) {
                    continue;
                }
                for (const dependency of this.expressionDependencies(expression, target)) {
                    if (dependency === target) {
                        continue;
                    }
                    const targets = edges.get(dependency) ?? new Set();
                    targets.add(target);
                    edges.set(dependency, targets);
                }
            }
        };
        for (const bind of Object.values(this._bindConfigs)) {
            addEdges(bind.path, [
                bind.calculate,
                bind.relevant,
                bind.required,
                bind.readonly,
                bind.constraint,
            ]);
        }
        for (const shape of this.definition.shapes ?? []) {
            const composedExpressions = [
                ...(shape.and ?? []),
                ...(shape.or ?? []),
                ...(shape.xone ?? []),
                shape.not,
            ].filter((entry) => typeof entry === 'string');
            addEdges(shape.target, [
                shape.constraint,
                shape.activeWhen,
                ...composedExpressions,
            ]);
        }
        return edges;
    }
    static normalizeDependencyPath(path) {
        return toBasePath(path.replace(/^\$/, '').replace(/^\./, ''));
    }
    static pathDependencyMatches(source, dependency) {
        return source === dependency
            || source.startsWith(`${dependency}.`)
            || dependency.startsWith(`${source}.`);
    }
    assertNoRemovedModeOption(options, method) {
        if (options && typeof options === 'object' && 'mode' in options) {
            throw new Error(`${method}: { mode } removed; pass { profile } instead. See packages/formspec-engine/README.md.`);
        }
    }
    assertValidationReportOptions(options, method) {
        this.assertNoRemovedModeOption(options, method);
        if (!options || typeof options !== 'object') {
            return;
        }
        for (const key of Object.keys(options)) {
            if (key !== 'profile') {
                throw new Error(`${method}: unknown validation option '${key}'; pass { profile }.`);
            }
        }
    }
    shapedEvalResult(base) {
        return mergeWasmEvalWithExternalValidations(base, {
            externalValidations: this._externalValidation,
        });
    }
    isCalculationRefusal(code) {
        return code === 'CIRCULAR_DEPENDENCY' || code === 'CALCULATE_TARGET_CONFLICT';
    }
    _evaluate(previousResult = this._fullResult, constructing = false, input = this._refusedInput ?? this.editingData()) {
        var _a;
        // Retry new Response creation if the host has since supplied a valid input or extension.
        const data = this._refusedCreation && !constructing
            ? this.createResponseData(input, this._refusedCreation.pendingPaths)
            : input;
        const baseResult = wasmEvaluateDefinition(this.definition, data, wasmEvaluateDefinitionPayload({
            nowIso: this.nowISO(),
            locale: this._runtimeContext.locale,
            previousResult,
            instances: this.instanceData,
            registryDocuments: this._registryDocuments,
            resolvedOptions: this.getResolvedOptions(),
            subjectType: this._responseSubject && (this._responseSubject.type ?? null),
            subjectKeys: this._responseSubject?.keys,
        }), this._extensionFunctions, this._extensionConstraints);
        const refusal = baseResult.validations.find(result => this.isCalculationRefusal(result.code));
        if (refusal && constructing) {
            throw new Error(String(refusal.message));
        }
        const evalResult = this.shapedEvalResult(baseResult);
        // Shape timing is enforced in Rust `revalidate` for the default continuous WASM eval;
        // no TS-side filter needed for parity with batch eval.
        const delta = diffEvalResults(this._previousEvalResult, evalResult);
        // Assign before patching: effects that run when the batch closes read `_fullResult` through FEL contexts.
        this._previousEvalResult = evalResult;
        this._fullResult = evalResult;
        this._refusedInput = evalResult.refused ? cloneValue(data) : undefined;
        if (!evalResult.refused) {
            this._calculatedPaths = new Set(evalResult.calculatedPaths);
            this._indexedBinds = evalResult.indexedBinds ?? {};
            // A resumed Response may carry a result for a newly resolved indexed
            // calculation. Discard that result from the editable draft.
            for (const path of this._calculatedPaths) {
                if (Object.prototype.hasOwnProperty.call(this._data, path)) {
                    delete this._data[path];
                    this._draftEditDirty = true;
                }
                if (this._displaySignalPaths.has(path))
                    (_a = this.signals)[path] ?? (_a[path] = this._rx.signal(null));
            }
        }
        this._rx.batch(() => {
            if (patchValueSignalsFromWasm({
                values: evalResult.values,
                signals: this.signals,
                data: this._data,
                bindAt: (path, basePath) => this.bindAt(path, basePath),
                isCalculated: (path, basePath) => this.isCalculated(path, basePath),
                refused: evalResult.refused,
            })) {
                this._draftEditDirty = true;
            }
            patchDeltaSignalsFromWasm(this._rx, delta, {
                relevantSignals: this.relevantSignals,
                requiredSignals: this.requiredSignals,
                readonlySignals: this.readonlySignals,
                validationResults: this.validationResults,
                shapeResults: this.shapeResults,
                variableSignals: this.variableSignals,
                variableSignalKeys: this._variableSignalKeys,
            });
            patchErrorSignalsFromWasm(this._rx, {
                validationResults: this.validationResults,
                errorSignals: this.errorSignals,
            });
            if (this._draftEditDirty) {
                this._draftEditDirty = false;
                this._draftEditVersion.value += 1;
            }
            this._evaluationVersion.value += 1;
        });
    }
    evaluateResultForTrigger(trigger, nowIso = this.nowISO(), options = {}) {
        const data = options.data ?? this._refusedInput ?? this.editingData();
        if (trigger === 'submit') {
            // A reactive report depends on edits, even if every answer was pruned from its data.
            this._evaluationVersion.value;
        }
        const evaluate = trigger === 'submit' ? wasmEvaluateFiled : wasmEvaluateDefinition;
        const result = evaluate(this.definition, data, wasmEvaluateDefinitionPayload({
            nowIso,
            locale: this._runtimeContext.locale,
            trigger,
            previousResult: options.data === undefined ? this._fullResult : null,
            explanations: this._explanations.value,
            instances: options.instances ?? this.instanceData,
            registryDocuments: this._registryDocuments,
            resolvedOptions: this.getResolvedOptions(),
            subjectType: trigger === 'submit' && this.definition.subject !== undefined
                ? (this._responseSubject?.type ?? null)
                : this._responseSubject && (this._responseSubject.type ?? null),
            subjectKeys: this._responseSubject?.keys,
            ...(trigger === 'submit' ? { referencedRowKeys: this._referencedRowKeys } : {}),
        }), this._extensionFunctions, this._extensionConstraints);
        return trigger === 'submit' || result.refused ? result : this.shapedEvalResult(result);
    }
    resolveRepeatPath(itemName) {
        return this.repeats[itemName] ? itemName : toBasePath(itemName);
    }
    clearRepeatSubtree(rootRepeatPath, firstIndex = 0) {
        const repeatPrefix = `${rootRepeatPath}[`;
        const includesPath = (path) => path.startsWith(repeatPrefix) && (firstIndex === 0 || Number(path.slice(repeatPrefix.length, path.indexOf(']', repeatPrefix.length))) >= firstIndex);
        for (const path of Object.keys(this._fieldViewModels)) {
            if (includesPath(path)) {
                delete this._fieldViewModels[path];
            }
        }
        for (const path of this._itemLabelSignals.keys()) {
            if (includesPath(path)) {
                this._itemLabelSignals.delete(path);
            }
        }
        for (const key of this._itemHelpTextSignals.keys()) {
            if (includesPath(key.slice(key.indexOf(':') + 1))) {
                this._itemHelpTextSignals.delete(key);
            }
        }
        const repeatDataPath = this.dataPathOfModelPath(rootRepeatPath);
        const dataPrefix = `${repeatDataPath}[`;
        for (const scope of [...this._undeclaredData.keys()]) {
            if (scope.startsWith(dataPrefix)) {
                const end = scope.indexOf(']', dataPrefix.length);
                if (end !== -1) {
                    const row = Number(scope.slice(dataPrefix.length, end));
                    if (firstIndex === 0 || row >= firstIndex) {
                        this._undeclaredData.delete(scope);
                    }
                }
            }
        }
        clearRepeatIndexedSubtree({
            includesPath,
            signals: this.signals,
            relevantSignals: this.relevantSignals,
            requiredSignals: this.requiredSignals,
            readonlySignals: this.readonlySignals,
            errorSignals: this.errorSignals,
            validationResults: this.validationResults,
            writeSources: this.writeSources,
            optionSignals: this.optionSignals,
            optionStateSignals: this.optionStateSignals,
            repeats: this.repeats,
            data: this._data,
        });
    }
    _createFieldVM(path, item) {
        const basePath = toBasePath(path);
        const vm = createFieldViewModel({
            rx: this._rx,
            localeStore: this._localeStore,
            templatePath: basePath,
            instancePath: path,
            id: `field-${path.replace(/[\.\[\]]/g, '-')}`,
            itemKey: item.key,
            dataType: item.dataType ?? 'string',
            getItemLabel: () => item.label,
            getItemHint: () => item.hint ?? null,
            getItemDescription: () => item.description ?? null,
            getItemLabels: () => item.labels,
            getLabelContext: () => this._labelContextSignal.value,
            getFieldValue: () => this.signals[path] ?? this._rx.signal(null),
            getRequired: () => this.requiredSignals[path] ?? this._rx.signal(false),
            getVisible: () => this.relevantSignals[path] ?? this._rx.signal(true),
            getReadonly: () => this.readonlySignals[path] ?? this._rx.signal(false),
            getDisabledDisplay: () => this.getDisabledDisplay(path),
            // Validation results are per instance; options are per template.
            getErrors: () => this.validationResults[path] ?? this._rx.signal([]),
            getConstraintMessage: () => this._bindConfigs[basePath]?.constraintMessage ?? null,
            getOptions: () => this.optionSignals[basePath] ?? this._rx.signal([]),
            getOptionsState: () => this.optionStateSignals[basePath] ?? this._rx.signal({ loading: false, error: null }),
            getOptionSetName: () => item.optionSet,
            setFieldValue: (value, options) => this.setValue(path, value, options),
            getWriteSource: () => { var _a; return ((_a = this.writeSources)[path] ?? (_a[path] = this._rx.signal(null))); },
            interpolate: (template) => this._interpolate(template, path),
            interpolateMessage: (template) => this._interpolate(template, path),
        });
        this._fieldViewModels[path] = vm;
    }
    /**
     * Locale §3.3.2: resolve `{{}}` in `template` in the binding scope of `itemPath` (form scope when empty),
     * one WASM call per template. Plain text skips the FEL context, so it tracks no evaluation signals.
     */
    _interpolate(template, itemPath = '') {
        if (!template.includes('{{')) {
            return template;
        }
        return parseJsonExact(this.felContext().interpolate(template, itemPath, true, this.nowISO(), this._extensionFunctions)).text;
    }
    getDisplayedIssuerPin() {
        if (this._resolvedIssuer
            && this._resolvedIssuerEpoch === this._issuerResolutionEpoch
            && this._resolvedIssuer.source !== 'unbranded') {
            return {
                url: this._resolvedIssuer.primary.url,
                version: this._resolvedIssuer.primary.version,
            };
        }
        const immediateSource = this._issuerOverride ?? definitionIssuerSource(this.definition);
        if (immediateSource?.kind === 'inline') {
            return {
                url: immediateSource.issuer.url,
                version: immediateSource.issuer.version,
            };
        }
        if (immediateSource?.kind === 'url') {
            throw new Error('Issuer URL must be resolved with getResolvedIssuer() before getResponse() can emit displayedIssuer');
        }
        return undefined;
    }
    /**
     * Submit-time pin of the Locale document whose strings the respondent saw — mirrors
     * {@link getDisplayedIssuerPin}. Reads the document {@link LocaleStore.getActiveDocument}
     * resolves for the active locale tag. A Locale document's identity is its target plus its
     * normalized locale (Locale spec), so the pin is `locale` + `version`, with the document's own
     * `url` when it declares one (Locale §url is OPTIONAL, unlike Issuer's). Undefined only when no
     * Locale document is active — the Definition's inline wording was shown.
     */
    getDisplayedLocalePin() {
        const doc = this._localeStore.getActiveDocument();
        if (!doc) {
            return undefined;
        }
        return { ...(doc.url ? { url: doc.url } : {}), version: doc.version, locale: doc.locale };
    }
}
FormEngine.instanceSourceCache = new Map();
function definitionIssuerSource(definition) {
    const issuer = definition.issuer;
    if (!issuer || typeof issuer !== 'object') {
        return undefined;
    }
    const record = issuer;
    if (record.$formspecIssuer === '1.0' && typeof record.url === 'string') {
        return { kind: 'inline', issuer: issuer };
    }
    if (typeof record.url === 'string') {
        return { kind: 'url', url: record.url };
    }
    return undefined;
}
function assertNeverReplayEvent(event) {
    const unreachable = event;
    throw new Error(`Unsupported replay event: ${unreachable.type}`);
}
