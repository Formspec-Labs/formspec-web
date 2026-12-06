/** @filedesc Tools-side public surface — FEL facade, assembly, mapping, view-models, taxonomy, locale store, WASM eval/lint/screener (ADR 0050 §8 — excluded from `engine-render-entry`). */
export { initFormspecEngineTools, isFormspecEngineToolsInitialized, loadProjectionLinter, } from './init-formspec-engine.js';
export { normalizeIndexedPath, itemAtPath, tokenizeFEL, analyzeFEL, normalizePathSegment, splitNormalizedPath, itemLocationAtPath, rewriteFELReferences, rewriteMessageTemplate, lintDocument, parseRegistry, findRegistryEntry, validateLifecycleTransition, wellKnownRegistryUrl, generateChangelog, computeDependencyGroups, printFEL, tryLiftConditionGroup, evaluateDefinition, evaluateFiled, getBuiltinFELFunctionCatalog, getFELDependencies, isValidFELIdentifier, sanitizeFELIdentifier, validateExtensionUsage, createSchemaValidator, rewriteFEL, } from './fel/fel-api.js';
export { analyzeExpressionInDefinition, getDefinitionInstanceReads, checkInstanceProjection } from './fel/fel-api-tools.js';
/** @deprecated Use `lintDocument(doc, { registryDocuments })`. */
export { wasmLintDocumentWithRegistries as lintDocumentWithRegistries } from './wasm-bridge-tools.js';
export { assembleDefinition, assembleDefinitionSync } from './assembly/assembleDefinition.js';
export { analyzeExperience, coverageFindings, referentialIntegrityFindings, targetDefinitionFindings, unresolvedItemRefFindings, } from './experience.js';
export { createFieldViewModel } from './field-view-model.js';
export { createFormViewModel } from './form-view-model.js';
export { prepareDocumentAttestations, finalizeDocumentAttestations, verifyDocumentAttestations } from './document-attestations.js';
