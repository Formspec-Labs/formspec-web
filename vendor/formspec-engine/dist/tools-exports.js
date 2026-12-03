/** @filedesc Tools-side public surface — FEL facade, assembly, mapping, view-models, taxonomy, locale store, WASM eval/lint/screener (ADR 0050 §8 — excluded from `engine-render-entry`). */
export { normalizeIndexedPath, itemAtPath, tokenizeFEL, analyzeFEL, normalizePathSegment, splitNormalizedPath, itemLocationAtPath, rewriteFELReferences, rewriteMessageTemplate, lintDocument, parseRegistry, findRegistryEntry, resolveVocabulary, validateLifecycleTransition, wellKnownRegistryUrl, generateChangelog, printFEL, tryLiftConditionGroup, evaluateDefinition, evaluateFiled, getBuiltinFELFunctionCatalog, getFELDependencies, isValidFELIdentifier, sanitizeFELIdentifier, validateExtensionUsage, createSchemaValidator, rewriteFEL, } from './fel/fel-api.js';
export { analyzeExpressionInDefinition, getDefinitionInstanceReads, checkInstanceProjection } from './fel/fel-api-tools.js';
export { createMappingEngine, RuntimeMappingEngine } from './mapping/RuntimeMappingEngine.js';
export { attachVerifiedJsonToken, isValidResponseAuthored, parseVerifiedJsonObject, selectResponses } from './wasm-bridge-tools.js';
/** FEL eval for tooling (WASM); returns a JSON-compatible value. */
export { wasmEvalFel as evalFEL } from './wasm-bridge-runtime.js';
/** @deprecated Use `lintDocument(doc, { registryDocuments })`. */
export { wasmLintDocumentWithRegistries as lintDocumentWithRegistries } from './wasm-bridge-tools.js';
export { wasmEvaluateScreenerDocument } from './wasm-bridge-runtime.js';
export { assembleDefinition, assembleDefinitionSync } from './assembly/assembleDefinition.js';
export { isNumericType, isDateType, isChoiceType, isTextType, isBinaryType, isBooleanType, isMoneyType, isUriType, } from './taxonomy.js';
export { interpolateMessage } from './interpolate-message.js';
export { LocaleStore } from './locale.js';
export { analyzeExperience, coverageFindings, referentialIntegrityFindings, targetDefinitionFindings, unresolvedItemRefFindings, } from './experience.js';
export { createFieldViewModel } from './field-view-model.js';
export { optionMatchesComboboxQuery } from './combobox-option-filter.js';
export { createFormViewModel } from './form-view-model.js';
export { evaluateResponseActionEffectExpression } from './response-action-effect-expression.js';
export { prepareDocumentAttestations, finalizeDocumentAttestations, verifyDocumentAttestations } from './document-attestations.js';
