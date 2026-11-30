import { createHash } from 'node:crypto';
import { createElement } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NATIVE_SOURCE_OPERATION_MILLISECONDS } from '../../src/shared/native-operation-budget.ts';
import { NativePackageRuntime } from '../../src/app/NativePackageRuntime.tsx';
import type { NativePackageBoot } from '../../src/composition/native-package.ts';
import { NativePackageRespondentHost } from '../../src/app/NativePackageRespondentHost.tsx';
import { createTestComposition, testDefinition } from '../fixtures/composition.ts';
import { departmentAppProfile } from '../../src/profiles/profiles.ts';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { initFormspecEngine } from '@formspec-org/engine/init-formspec-engine';
import { createFormEngine, hashSigningContent } from '@formspec-org/engine/render';
import { createSemanticControlRegistry } from '@formspec-org/react';
import { canonicalResponseHandoffBytes, canonicalResponseSignedPayloadBytes } from '@formspec-org/integrity-canonical';
import { composeSurfaceApp, flattenRegistryEntries, dereferenceBundleExport, resolveDataSourceDescriptor, planStaticContent, type BundleExport } from '@formspec-org/surface';
import { RESPONSE_REVIEW_WIDGET_SHAPE, SIGNING_CEREMONY_WIDGET_SHAPE, deriveSurfaceRuntimeGeneration, responseReviewHash, starterWidgetModule, STRUCTURED_PANEL_CONFIG_SCHEMA, STRUCTURED_PANEL_DELIVERY_CONTRACT_ID, STRUCTURED_PANEL_RENDERED_CONFIG_NODES, ACCEPTED_RESPONSE_REVIEW_WIDGET_SHAPE, RESPONSE_REVIEW_COPY_KEYS, type ResponseReviewData } from '@formspec-org/surface-react';
import type { DataSourcesDocument, FormResponse, LocaleDocument, ResponseActionsDocument, SigningContent } from '@formspec-org/types';
import { sampleFormDefinition, sampleFormResponse, sampleIntakeHandoff } from '../../src/adapter-conformance/fixtures.ts';
import { createNativePackageSigningHost, captureFields, type NativePackageSigningHostPolicy } from '../../src/shared/native-package-signing-host.ts';
import type { RespondentEngineExchange } from '../../src/app/RespondentRuntime.tsx';
import type { HydratedEvaluationCandidate } from '../../src/ports/evaluation-hydration.ts';
import { computeJcsSha256Digest } from '../../src/adapters/http/response-action-ledger.ts';
import type { SavedResponseDraft, SignedResponseSigning } from '../../src/ports/response-signing.ts';
import { isUuidV7IdempotencyKey } from '../../src/shared/idempotency-key.ts';
import { createHttpAdapterCohort } from '../../src/adapters/http/cohort.ts';
import { createTaskComposition } from '../../src/composition/task.ts';
import { detachedSignatureProtectedHeader, encodeCoseSign1 } from '@formspec-org/integrity-cose';
import { loadCanonicalSigningContentValidator, validateCanonicalFormResponse } from '../../src/adapters/schema/index.ts';
import { jsonResponse, recordingFetch } from '../adapters/http/test-fetch.ts';
import { HttpTaskCompletion } from '../../src/adapters/http/task-completion.ts';
import { createTaskResponseCompletion } from '../../src/shared/task-response-completion.ts';
import { HttpTaskCandidateHydration } from '../../src/adapters/http/task-candidate-hydration.ts';
import { hydrationFixture } from '../adapters/http/screener-hydration-fixture.ts';
import { testScopeKey } from '../fixtures/scope.ts';
import type { ScreenerAssociation, ScreenerRetention } from '../../src/ports/screener-retention.ts';
import type { ScreenerHydration } from '../../src/ports/screener-hydration.ts';
import type { SurfaceScreenerCompletionRequest } from '@formspec-org/surface-react';

beforeAll(() => initFormspecEngine());
const hashResponse = async (response: FormResponse) => createHash('sha256').update(canonicalResponseHandoffBytes(response)).digest('hex');
function fixture(attachment = false, signingScope?: NativePackageSigningHostPolicy['signingScope'], configure?: (policy: NativePackageSigningHostPolicy) => void, subjectRef?: string, engineOptions?: Parameters<typeof createFormEngine>[1]) {
  const definition = { ...sampleFormDefinition, items: attachment ? [{ key: 'fullName', type: 'field' as const, dataType: 'attachment' as const, label: 'Photo' }] : sampleFormDefinition.items, instances: { readiness: { readonly: false, data: { owned: false, ready: false } } } };
  const locale: LocaleDocument = { $formspecLocale: '2.0', url: 'urn:test:locale:en', version: '1', locale: 'en',
    target: { kind: 'definition', url: definition.url }, strings: {} };
  const response: FormResponse & { id: string } = { ...sampleFormResponse, id: 'stable-id', displayedLocale: { url: locale.url, version: locale.version, locale: locale.locale }, data: attachment ? { fullName: { kind: 'attachment-ref', uri: 'attachment:owned', mimeType: 'image/png', contentType: 'image/png', filename: 'photo.png', size: 1, hash: `sha256:${'a'.repeat(64)}` } } : sampleFormResponse.data };
  const source = { ref: `${definition.url}#/extensions/x-formspec-signing-content/entries/en`, version: '1' };
  const content = { source, locale: 'en', documentId: 'doc', signingIntent: 'urn:test:sign', declaration: 'Declaration',
    affirmationText: 'Affirmation', delegatedSigningNotice: 'Notice', paperAlternative: 'Paper', electronicConsent: {
      text: 'Consent', controlLabel: 'Consent', textRef: 'urn:test:consent', version: '1' } } satisfies SigningContent;
  const document: ResponseActionsDocument = { $formspecResponseActions: '1.0', version: '1', scope: 'response', targetDefinition: { url: definition.url },
    actions: ['save', 'prepare', 'sign'].map(id => ({ id, intent: 'x-test', validation: { profile: 'on-submit', blocking: 'block-on-error', persistence: 'complete-response' },
      effects: [{ type: 'serviceRequest', requestRef: id, idempotencyKey: '@invocation.id' }] })) as unknown as ResponseActionsDocument['actions'],
    'x-formspec-runtime': { version: '1.0', requests: ['save', 'prepare', 'sign'].map(id => ({ id, adapter: 'http-json', successStatuses: [200],
      request: { method: id === 'save' || id === 'sign' ? 'POST' : 'PATCH', pathTemplate: id === 'save' ? '/runtime/forms/{formId}/drafts' : id === 'sign' ? '/drafts/{draftId}/sign' : '/drafts/{draftId}',
        pathBindings: id === 'save' ? { formId: { from: 'input', path: 'formId' } } : { draftId: { from: 'input', path: 'draftId' } },
        bodyBindings: { '/canonical_response': { from: 'input', path: 'frozenResponse' } } } })) as unknown as NonNullable<ResponseActionsDocument['x-formspec-runtime']>['requests'] } };
  const names = ['definition', 'presentation', 'content', 'response', 'draft', 'actor', 'signingResult', 'actionLabels', 'review'];
  const catalog: DataSourcesDocument = { $formspecDataSources: '1.0', id: 'urn:test:catalog', version: '1', sources: names.map(name => ({
    id: `host:${name}`, kind: 'host-state', owner: 'host', scope: 'route', availability: { level: 'slot', surfaceRef: 'urn:test:surface', routeRef: 'review', slotId: 'review' },
    runtime: { delivery: 'live', cache: { mode: 'subscribe' }, authorizationBoundary: 'host', failureMode: 'block-render',
      provenance: { kind: 'host-state', source: `${['definition', 'presentation'].includes(name) ? 'admitted-response-review' : 'admitted-signing-cohort'}:${name}` } },
    schema: { type: 'object' } })) as unknown as DataSourcesDocument['sources'] };
  const bundle: BundleExport = { manifest: { modules: [{ id: 'test', version: '0.1.0' }], definitions: [{ url: definition.url }], responseActions: { url: 'urn:test:actions' }, dataSources: [{ url: catalog.id }] },
    documents: { [definition.url]: definition, 'urn:test:actions': document, [catalog.id]: catalog, [locale.url!]: locale } };
  let version = 0;
  async function saved(value: FormResponse): Promise<SavedResponseDraft> {
    const draft = { id: 'owned-id', version: ++version, responseHash: await hashResponse(value) };
    return { draftKey: { formUrl: definition.url, formVersion: definition.version, ...(subjectRef ? { subjectRef } : {}) }, response: value, draft, actor: { id: 'server-actor' },
      evidence: { draft_id: draft.id, draft_version: draft.version, form_version_id: 'publication', subject_ref: 'server-actor', status: 'in_progress', draft_state: value.data, canonical_response: value } };
  }
  const saveDraft = vi.fn<NativePackageSigningHostPolicy['controller']['signing']['saveDraft']>(async input => saved(input.response));
  const prepare = vi.fn(async (input: Parameters<NativePackageSigningHostPolicy['controller']['signing']['prepare']>[0]) => ({ ...await saved(input.response), content }));
  const sign = vi.fn(async (input: Parameters<NativePackageSigningHostPolicy['controller']['signing']['sign']>[0]) => ({ ...input.preparation, ...await saved({ ...input.preparation.response, authoredSignatures: [{}] as unknown as FormResponse['authoredSignatures'] }), verification: { mode: 'delegated-service-key' as const, provider: 'urn:test:delegated', keyId: 'key' } }));
  const read = vi.fn(async () => new Blob(['actual bytes']));
  const invalidateAuthority = vi.fn(); const assertOwner = vi.fn();
  const policy: NativePackageSigningHostPolicy = { signingScope, bundle, moduleId: 'test', definition, registryEntries: [], locales: [locale], publication: { formId: 'form', formVersionId: 'publication' },
    responseId: response.id, initialLocale: 'en', clearDraftAccess: vi.fn(async () => {}), readiness: { instance: 'readiness', readyPath: 'ready', ownedPath: 'owned' },
    controller: { roles: Object.fromEntries([['saveInitial', 'save'], ['prepare', 'prepare'], ['sign', 'sign']].map(([role, actionRef]) => [role,
      { document, actionRef, requestRef: actionRef, artifactRef: 'urn:test:actions', artifactDigest: `sha256:${'b'.repeat(64)}`, ...(role === 'sign' ? { widgetSource: { moduleId: 'test', widgetName: 'SigningCeremony', slotId: 'review', outputName: 'sign', route: { surfaceId: 'surface', routeId: 'review', routeClass: 'ceremony', params: {} } }, responseSource: { inputName: 'response', catalogRef: catalog.id, sourceRef: 'host:response' } } : {}) }])),
      signing: { saveDraft, prepare, sign }, submitTransport: { submit: vi.fn() }, validateResponse: () => true, hashResponse },
    buildHandoff: () => sampleIntakeHandoff,
    signingContext: () => ({ source, locale: 'en' }), semanticScope: (responseId, renderInstance) => ({ responseId,
      registry: createSemanticControlRegistry(), renderInstanceId: String(renderInstance), definitionArtifact: { artifactRef: definition.url, artifactDigest: `sha256:${'a'.repeat(64)}` } }),
    bindings: Object.fromEntries(names.map(name => [name, { catalogRef: catalog.id, sourceRef: `host:${name}` }])), actionLabels: () => ({}),
    validatePayload: () => ({ valid: true }), attachmentStore: { upload: vi.fn(), read }, assertOwner, invalidateAuthority,
    reviewResponseDigest: hashResponse, canonicalResponseHandoffBytes };
  configure?.(policy);
  const host = createNativePackageSigningHost(policy);
  const engine = createFormEngine(definition, engineOptions); engine.loadLocale(locale); engine.setLocale(locale.locale); engine.loadResponseData(response.data as Parameters<typeof engine.loadResponseData>[0]);
  const replacements: ReturnType<typeof createFormEngine>[] = [];
  async function attach() { return host.configureRuntime({ engine, definition,
    ...(configure ? { exchangeEngine: async (request: RespondentEngineExchange) => {
      request.assertCurrent(); request.adopt(); replacements.push(request.engine as ReturnType<typeof createFormEngine>);
    } } : {}), draftKey: { formUrl: definition.url, formVersion: definition.version, ...(subjectRef ? { subjectRef } : {}) }, claim: null, activeLocale: 'en' }); }
  async function invoke(lease: Awaited<ReturnType<typeof attach>>, actionRef: string, invocationId = `node:${actionRef}`) {
    return lease.responseActionInvoker({ document, actionRef, invocationContext: { invocationId },
      ports: { dispatchHostEvent: vi.fn(), submit: () => ({ response, validationReport: engine.getValidationReport({ profile: 'on-submit' }) }) } });
  }
  async function prepared() { const lease = await attach(); await invoke(lease, 'save'); await invoke(lease, 'prepare');
    await vi.waitFor(() => expect(host.getSnapshot().runtime).toBeDefined()); return lease; }
  function load(name: string) { const runtime = host.getSnapshot().runtime!;
    return runtime.dataSourceLoader({ descriptor: resolveDataSourceDescriptor([{ catalogRef: catalog.id, document: catalog }], policy.bindings[name])!,
      context: { surfaceId: 'surface', surfaceRef: 'urn:test:surface', routeId: 'review', slotId: 'review', params: {}, sessionGeneration: host.getSnapshot().generation } }); }
  async function reviewData() { const loaded = await Promise.all(['definition', 'response', 'presentation'].map(load));
    return Object.fromEntries(loaded.map((result, i) => { if (result.status !== 'loaded') throw Error('not loaded');
      return [['definition', 'response', 'presentation'][i], result.value]; })) as unknown as ResponseReviewData; }
  return { policy, host, engine, response, read, prepare, sign, saveDraft, invalidateAuthority, assertOwner, attach, invoke, prepared, load, reviewData, replacements };
}

function unexecutedHostEvents(bundle: BundleExport, definitionUrl: string) {
  return Object.entries(bundle.documents).flatMap(([artifactRef, raw]) => {
    const document = raw as ResponseActionsDocument;
    return document.targetDefinition?.url === definitionUrl ? (document.actions ?? []).flatMap(action => {
      const effect = action.effects?.length === 1 ? action.effects[0] : undefined;
      return effect?.type === 'hostEvent' ? [{ artifactRef, actionRef: action.id, eventName: effect.eventName,
        handle: async () => { throw new Error('Unexecuted fixture host capability'); } }] : [];
    }) : [];
  });
}

function siblingModulePolicy(test: ReturnType<typeof fixture>) {
  const module = { id: 'x-sibling-review', version: '0.1.0' };
  const registryUrl = 'urn:test:sibling-registry'; const surfaceUrl = 'urn:test:surface';
  const common = { version: '0.1.0', status: 'stable', description: 'Generic sibling widget', compatibility: { formspecVersion: '>=1.0.0' } };
  const registry = { $formspecRegistry: '1.1', publisher: { name: 'Test' }, published: '2026-01-01T00:00:00Z', entries: [
    { ...common, name: module.id, category: 'module', contributes: ['x-sibling-panel', 'x-sibling-accepted'] },
    { ...common, name: 'x-sibling-panel', category: 'widget', widgetShape: {
      widgetName: 'StructuredPanel', props: STRUCTURED_PANEL_CONFIG_SCHEMA,
      deliveryContractId: STRUCTURED_PANEL_DELIVERY_CONTRACT_ID, renderedConfigNodes: STRUCTURED_PANEL_RENDERED_CONFIG_NODES,
    } },
    { ...common, name: 'x-sibling-accepted', category: 'widget', widgetShape: ACCEPTED_RESPONSE_REVIEW_WIDGET_SHAPE },
  ] };
  const bundle: BundleExport = { ...test.policy.bundle, manifest: { ...test.policy.bundle.manifest,
    modules: [...test.policy.bundle.manifest.modules!, module], registries: [{ url: registryUrl }], surfaces: [{ url: surfaceUrl }], entrySurface: surfaceUrl },
    documents: { ...test.policy.bundle.documents, [registryUrl]: registry, [surfaceUrl]: {
      $formspecSurface: '0.2', id: 'surface', entry: 'review', routes: [{ id: 'review', path: '/', slots: [
        { id: 'sibling-panel', slotType: 'module-widget', binding: { moduleId: module.id, widgetName: 'StructuredPanel', config: {} } },
      ] }],
    } } };
  return { ...test.policy, bundle, modules: bundle.manifest.modules,
    registryEntries: flattenRegistryEntries(dereferenceBundleExport(bundle).registries).entries };
}

describe('generic native package signing session', () => {
  it('refuses signing when the validation snapshot has different calculated data from the saved Response', async () => {
    let changed = false;
    const test = fixture(false, undefined, policy => { policy.createEngine = (definition, options) => {
      const engine = createFormEngine(definition, options);
      const capture = engine.getResponseSnapshot.bind(engine);
      engine.getResponseSnapshot = (meta, profile) => {
        const snapshot = capture(meta, profile);
        if (changed && profile === 'on-submit') snapshot.response.data.fullName = 'Changed during validation';
        return snapshot;
      };
      return engine;
    }; });
    const lease = await test.prepared(); const data = await test.reviewData();
    test.host.reviewOptions.onReviewState!({ status: 'ready', contextIdentity: await responseReviewHash(data),
      responseHash: data.presentation.responseHash, actorRef: data.presentation.actorRef, draft: data.presentation.draft,
      locale: data.presentation.locale, phase: data.presentation.phase });
    const prepared = test.host.getSnapshot().controller!.prepared!;
    const admission = test.policy.controller.roles.sign!;
    changed = true;
    const result = await test.host.widgetExecutor({ document: admission.document, actionRef: admission.actionRef, invocationId: 'changed-validation',
      source: admission.widgetSource!, responseContext: { inputName: 'response', source: { catalogRef: 'urn:test:catalog', sourceRef: 'host:response' },
        definition: test.policy.definition, response: prepared.response }, input: { draftId: prepared.draft.id, draftVersion: prepared.draft.version,
        responseId: prepared.response.id!, responseHash: prepared.draft.responseHash, source: prepared.content.source as never,
        locale: 'en', signerName: 'Actual signer', consentAccepted: true } });
    expect('invocation' in result ? result.invocation.status : result.status).not.toBe('completed');
    expect(test.sign).not.toHaveBeenCalled();
    expect(prepared.response.data.fullName).not.toBe('Changed during validation');
    lease.dispose(); test.host.dispose(); test.engine.dispose();
  });
  it.each(['current', 'retired during read', 'delayed outcome unknown'] as const)('reads and restores only a current Source signed task in a fresh native host: %s', async mode => {
    const baseline = fixture(); baseline.host.dispose(); baseline.engine.dispose();
    const { policy } = baseline;
    const source = policy.signingContext('en').source;
    const content = { source, locale: 'en', documentId: 'doc', signingIntent: 'urn:test:sign', declaration: 'Declaration',
      affirmationText: 'Affirmation', delegatedSigningNotice: 'Notice', paperAlternative: 'Paper',
      electronicConsent: { text: 'Consent', controlLabel: 'Consent', textRef: 'urn:test:consent', version: '1' } } satisfies SigningContent;
    policy.definition.extensions = { 'x-formspec-signing-content': { version: '1.0', entries: { en: content } } };
    const locale: LocaleDocument = { $formspecLocale: '2.0', url: 'urn:test:locale:en', version: '1', locale: 'en',
      target: { kind: 'definition', url: policy.definition.url }, strings: {} };
    policy.locales = [locale]; policy.bundle = { ...policy.bundle, documents: { ...policy.bundle.documents, [locale.url!]: locale } };
    const validateContent = await loadCanonicalSigningContentValidator();
    const documentHash = await hashSigningContent(content, validateContent);
    const unsigned: FormResponse = { ...baseline.response, displayedLocale: { url: locale.url!, version: locale.version, locale: 'en' },
      extensions: { 'x-formspec-signing-content': { version: '1.0', issuer: 'https://source.example.test/tenant/workspace/production', content, draftId: 'owned-id', draftVersion: 7,
        actorRef: 'server-actor', signerName: 'Generic signer', consentAccepted: true, signedAt: '2026-10-08T12:00:00Z',
        documentHash, documentHashAlgorithm: 'sha-256' } } };
    const digest = createHash('sha256').update(canonicalResponseSignedPayloadBytes(unsigned)).digest('hex');
    const signatureValue = btoa(String.fromCharCode(...encodeCoseSign1(detachedSignatureProtectedHeader(-8,
      new TextEncoder().encode('key'), 'urn:formspec:sig-method:ed25519-cose-sign1@1'), null, new Uint8Array(64))));
    const response: FormResponse = { ...unsigned, authoredSignatures: [{ signatureId: 'neutral-signature', ceremonyId: 'neutral-ceremony',
      signatureProvider: 'urn:formspec:provider:delegated-response@1', documentId: content.documentId, signingIntent: content.signingIntent,
      signatureValue, signerId: 'server-actor', signerName: 'Generic signer', consentAccepted: true,
      consentTextRef: content.electronicConsent.textRef, consentVersion: content.electronicConsent.version, affirmationText: content.affirmationText,
      documentHash, documentHashAlgorithm: 'sha-256', signedPayload: { canonicalization: 'formspec-response-signing-v1',
        digestAlgorithm: 'sha-256', digest, responseId: unsigned.id!, definitionUrl: unsigned.definitionUrl,
        definitionVersion: unsigned.definitionVersion, signedAt: '2026-10-08T12:00:00Z', signingIntent: content.signingIntent } }] };
    const signedDraft = { draftId: 'owned-id', expectedSignedDraftVersion: 8, expectedSignedResponseHash: `sha256:${await hashResponse(response)}`,
      associationHash: `sha256:${'b'.repeat(64)}`, taskBindingHash: `sha256:${'c'.repeat(64)}` };
    const view = { draft_id: 'owned-id', draft_version: 8, form_version_id: 'publication', subject_ref: 'server-actor', status: 'in_progress',
      draft_state: response.data, canonical_response: response, taskDraft: { version: 1, associationHash: signedDraft.associationHash,
        taskBindingHash: signedDraft.taskBindingHash, signedDraft } };
    const selection = { taskId: 'urn:wos:default_process_01hw7rm71vfay8vvw14d2pf2db/tasks/neutral',
      processId: 'urn:wos:default_process_01hw7rm71vfay8vvw14d2pf2db', definitionUrl: response.definitionUrl, definitionVersion: response.definitionVersion };
    let sourceCurrent = true; let retireDuringRead = false;
    const fetchImpl = vi.fn(async () => { if (retireDuringRead) sourceCurrent = false; return Response.json(view); });
    const complete = vi.fn(async () => {
      if (mode === 'delayed outcome unknown') return new Promise<Response>(() => {});
      return Response.json({ taskId: selection.taskId, processId: selection.processId, outcome: 'completed',
        newStatus: 'submitted', occurredAt: '2026-10-08T12:05:00Z' }, { headers: { 'cache-control': 'private, no-store' } });
    });
    const cohort = await createTaskComposition({ source: { scopeKey: testScopeKey, baseUrl: 'https://source.test', accessToken: 'respondent', fetchImpl },
      wos: { scopeKey: testScopeKey, baseUrl: 'https://wos.test', accessToken: 'respondent', fetchImpl: complete },
      launch: { version: 1, taskId: selection.taskId, expectedTaskRevision: 'neutral-task-revision', formVersionId: 'publication', formVersionHash: `sha256:${'a'.repeat(64)}` },
      completionTimeoutMs: 10_000, completion: selection, draftKey: { formUrl: response.definitionUrl, formVersion: response.definitionVersion, subjectRef: 'server-actor' },
      formId: 'form', definition: policy.definition, locales: [locale], signing: { validateResponse: validateCanonicalFormResponse, validateContent,
        signingProfileDigest: async value => createHash('sha256').update(canonicalResponseSignedPayloadBytes(value)).digest('hex'), keyId: 'key', expectedIssuer: 'https://source.example.test/tenant/workspace/production',
        preSignCandidate: async () => ({ assertCurrent() {} }) }, resumeMetadata: { read: () => undefined, write() {}, remove() {} },
      assertCurrentSource() { if (!sourceCurrent) throw new Error('Selected task owner retired'); }, assertCurrentWos() {}, launchOperationId: 'neutral-resume' },
      { signal: new AbortController().signal, assertCurrent() {} });
    retireDuringRead = mode === 'retired during read';
    const reading = cohort.draftStore.readState!({ formUrl: response.definitionUrl, formVersion: response.definitionVersion, subjectRef: 'server-actor' });
    if (mode === 'retired during read') {
      await expect(reading).rejects.toThrow('Selected task owner retired'); expect(complete).not.toHaveBeenCalled();
      expect(fetchImpl).toHaveBeenCalledTimes(2); return;
    }
    const state = await reading;
    if (state?.kind !== 'active' || !state.signed) throw new Error('Signed task read required');
    const submitRole = structuredClone(policy.controller.roles.sign!); submitRole.actionRef = 'submit'; submitRole.requestRef = 'submit';
    submitRole.widgetSource!.outputName = 'submit';
    submitRole.document.actions = [{ id: 'submit', intent: 'x-submit', validation: { profile: 'on-submit', blocking: 'block-on-error', persistence: 'complete-response' },
      effects: [{ type: 'serviceRequest', requestRef: 'submit', idempotencyKey: '@invocation.id' }] }];
    submitRole.document['x-formspec-runtime'] = { version: '1.0', requests: [{ id: 'submit', adapter: 'http-json', successStatuses: [200], request: {
      method: 'POST', pathTemplate: '/api/v1/tasks/{taskId}/response', pathBindings: { taskId: { from: 'input', path: 'taskId' } },
      bodyDefaults: { definitionUrl: selection.definitionUrl, definitionVersion: selection.definitionVersion },
      bodyBindings: { '/response': { from: 'input', path: 'frozenResponse' }, '/signedDraft': { from: 'input', path: 'signedDraft' } } } }] };
    const document = policy.controller.roles.sign!.document;
    document.actions.push(...submitRole.document.actions);
    document['x-formspec-runtime']!.requests.push(...submitRole.document['x-formspec-runtime']!.requests);
    submitRole.document = document;
    policy.controller.roles.submit = submitRole; policy.controller.completion = cohort.completion; policy.controller.signing = cohort.responseSigning;
    const application = { caseLedgerId: 'urn:wos:neutral-case', caseReference: 'APP-TEST', draftRef: 'urn:formspec:draft:owned-id', status: 'in-progress' as const };
    const loadApplication = vi.fn(async () => ({ ...application, status: 'submitted' as const }));
    if (mode === 'delayed outcome unknown') {
      const registry = { $formspecRegistry: '1.1', publisher: { name: 'Test' }, published: '2026-01-01T00:00:00Z', entries: [
        { name: 'test', category: 'module', version: '0.1.0', status: 'stable', description: 'Neutral signing module', compatibility: { formspecVersion: '>=1.0.0' }, contributes: ['x-neutral-signing'] },
        { name: 'x-neutral-signing', category: 'widget', version: '0.1.0', status: 'stable', description: 'Neutral signing widget', compatibility: { formspecVersion: '>=1.0.0' }, widgetShape: SIGNING_CEREMONY_WIDGET_SHAPE },
      ] };
      (policy.bundle.documents[policy.bindings.response.catalogRef] as DataSourcesDocument).sources.find(entry => entry.id === 'host:response')!.schema = { $ref: 'https://formspec.org/schemas/response/1.0' };
      document.actions.find(action => action.id === 'submit')!.label = { literal: 'Submit' };
      submitRole.widgetSource!.route.surfaceRef = 'urn:test:surface';
      policy.controller.roles.sign!.widgetSource!.route.surfaceRef = 'urn:test:surface';
      policy.bundle = { ...policy.bundle, manifest: { ...policy.bundle.manifest, responseActions: undefined, responseActionDocuments: [{ url: 'urn:test:actions' }], registries: [{ url: 'urn:test:registry' }], surfaces: [{ url: 'urn:test:surface' }], entrySurface: 'urn:test:surface' }, documents: { ...policy.bundle.documents,
        'urn:test:registry': registry, 'urn:test:surface': { $formspecSurface: '0.3', id: 'surface', entry: 'review', routes: [{ id: 'review', path: '/review', routeClass: 'ceremony', slots: [{ id: 'review', slotType: 'module-widget', binding: {
          moduleId: 'test', widgetName: 'SigningCeremony', config: { requireResponseReview: false, contentRefs: { en: source }, copy: { en: {
            heading: 'Review signed response', readInstruction: 'Read the declaration', readConfirmation: 'I read it', signerName: 'Name', pending: 'Submitting', signed: 'Signed response saved', failed: 'Submission failed', unavailable: 'Unavailable',
          } } }, dataBindings: Object.fromEntries(['content', 'response', 'draft', 'actor', 'signingResult', 'actionLabels'].map(name => [name, policy.bindings[name]])), actionBindings: { submit: { actionRef: 'submit', responseInput: 'response' } },
        } }] }] },
      } };
      policy.registryEntries = flattenRegistryEntries(dereferenceBundleExport(policy.bundle).registries).entries;
      policy.definition.instances!.readiness.data = { owned: false, ready: false, canStart: false, started: false, persistentSaving: false };
      policy.applicationReadiness = { instance: 'readiness', canStartPath: 'canStart', startedPath: 'started', persistentSavingPath: 'persistentSaving' };
      policy.controller.roles.startApplication = policy.controller.roles.saveInitial;
      policy.controller.applicationLifecycle = { capabilities: { earlyCaseCreation: true, persistentSaving: true, formVersionId: 'publication' }, start: vi.fn(), load: loadApplication };
    }
    const host = createNativePackageSigningHost(policy); const engine = createFormEngine(policy.definition);
    engine.loadLocale(locale); engine.setLocale('en'); engine.loadResponseData(response.data as Parameters<typeof engine.loadResponseData>[0]);
    const lease = await host.configureRuntime({ engine, definition: policy.definition, draftKey: state.signed.draftKey, claim: null,
      activeLocale: 'en', restoredResponse: state.response, restoredSigning: state.signed, ...(mode === 'delayed outcome unknown' ? { restoredApplication: application } : {}) });
    expect(host.getSnapshot().controller?.signed).toEqual(state.signed); expect(complete).not.toHaveBeenCalled();
    const runtime = host.getSnapshot().runtime!;
    const review = Object.fromEntries(await Promise.all(['definition', 'response', 'presentation'].map(async name => {
      const loaded = await runtime.dataSourceLoader({ descriptor: resolveDataSourceDescriptor(host.bundle.dataSources!, policy.bindings[name])!,
        context: { surfaceId: 'surface', surfaceRef: 'urn:test:surface', routeId: 'review', slotId: 'review', params: {}, sessionGeneration: host.getSnapshot().generation } });
      if (loaded.status !== 'loaded') throw new Error('Review unavailable'); return [name, loaded.value];
    }))) as unknown as ResponseReviewData;
    host.reviewOptions.onReviewState!({ status: 'ready', contextIdentity: await responseReviewHash(review), responseHash: review.presentation.responseHash,
      actorRef: review.presentation.actorRef, draft: review.presentation.draft, locale: review.presentation.locale, phase: review.presentation.phase });
    if (mode === 'delayed outcome unknown') {
      const props = { host, composition: createTestComposition({ definition: testDefinition }), config: departmentAppProfile,
        componentDocument: {} as never, componentRouteResolver: vi.fn(), localeDocuments: [locale], location: '/review', onNavigate: vi.fn() };
      const mounted = render(createElement(NativePackageRespondentHost, props));
      try {
        const submit = await screen.findByRole('button', { name: 'Submit' });
        await vi.waitFor(() => expect((submit as HTMLButtonElement).disabled).toBe(false));
        vi.useFakeTimers();
        await act(async () => { fireEvent.click(submit); await vi.advanceTimersByTimeAsync(10_000); });
        vi.useRealTimers();
        expect(host.getSnapshot().controller).toMatchObject({ phase: 'outcome-unknown', reason: 'completion-outcome-unknown' });
        // The ceremony stays silent in this state; the Runtime shell owns the localized message.
        await vi.waitFor(() => expect((submit as HTMLButtonElement).disabled).toBe(true));
        expect(screen.queryByText('Submission failed')).toBeNull();
        expect((submit as HTMLButtonElement).disabled).toBe(true);
        await act(async () => { await host.refreshApplication!(); });
        mounted.rerender(createElement(NativePackageRespondentHost, { ...props }));
        expect(host.getSnapshot().application?.status).toBe('submitted');
        expect(loadApplication).toHaveBeenCalledOnce();
        expect(screen.queryByText('Submission failed')).toBeNull();
        expect(host.getSnapshot().controller).toMatchObject({ phase: 'outcome-unknown', reason: 'completion-outcome-unknown' });
        expect(props.onNavigate).not.toHaveBeenCalled();
        const fencedSubmit = screen.getByRole('button', { name: 'Submit' }) as HTMLButtonElement;
        expect(fencedSubmit.disabled).toBe(true);
        // A forced DOM enable still must not redispatch through the mounted UI.
        fencedSubmit.disabled = false;
        await act(async () => { fireEvent.click(fencedSubmit); });
        fencedSubmit.disabled = true;
        expect((screen.getByRole('button', { name: 'Submit' }) as HTMLButtonElement).disabled).toBe(true);
        expect(complete).toHaveBeenCalledOnce();
        const completionInit = (complete.mock.calls[0] as unknown as [string, RequestInit])[1];
        // WOS completion selects the composition's one scope key, the same one Source calls send.
        expect(new Headers(completionInit.headers).get('x-stack-scope-key')).toBe(testScopeKey);
        const completionBody = JSON.parse(String(completionInit.body));
        expect(completionBody.response).toEqual(response);
        expect(completionBody.signedDraft).toEqual(signedDraft);
        expect(canonicalResponseSignedPayloadBytes(host.getSnapshot().controller!.signed!.response)).toEqual(canonicalResponseSignedPayloadBytes(response));
        expect(host.getSnapshot().controller?.signed?.response.authoredSignatures).toEqual(response.authoredSignatures);
        expect(fetchImpl).toHaveBeenCalledTimes(2); // No Source Save, Prepare or Sign writes after reopening.
        expect(baseline.saveDraft).not.toHaveBeenCalled(); expect(baseline.prepare).not.toHaveBeenCalled(); expect(baseline.sign).not.toHaveBeenCalled();
      } finally { vi.useRealTimers(); cleanup(); lease.dispose(); engine.dispose(); host.dispose(); }
      return;
    }
    const result = await host.widgetExecutor({ document: submitRole.document, actionRef: 'submit', invocationId: 'neutral-separate-submit', source: submitRole.widgetSource!,
      responseContext: { inputName: 'response', source: { catalogRef: policy.bindings.response.catalogRef, sourceRef: policy.bindings.response.sourceRef },
        definition: policy.definition, response }, input: { draftId: 'owned-id', draftVersion: 8, canonical_response: response as never } });
    expect('invocation' in result ? result.invocation.status : result.status).toBe('completed'); expect(complete).toHaveBeenCalledOnce();
    expect(host.getSnapshot().controller?.signed?.response).toEqual(response);
    expect(fetchImpl).toHaveBeenCalledTimes(2); // task launch/resume and authenticated owned draft read only
    expect(baseline.saveDraft).not.toHaveBeenCalled(); expect(baseline.prepare).not.toHaveBeenCalled(); expect(baseline.sign).not.toHaveBeenCalled();
    lease.dispose(); engine.dispose(); host.dispose();
  });
  it('publishes editable activity only for the current form lease and refuses retired actions', async () => {
    const test = fixture();
    expect(test.host.getSnapshot().editableSessionActive).toBe(false);
    const first = await test.attach();
    expect(test.host.getSnapshot().editableSessionActive).toBe(true);
    expect(test.host.getSnapshot().runtime).toBeUndefined();
    const secondEngine = createFormEngine(test.policy.definition);
    const second = await test.host.configureRuntime({ engine: secondEngine, definition: test.policy.definition,
      draftKey: { formUrl: test.policy.definition.url, formVersion: test.policy.definition.version }, claim: null, activeLocale: 'en' });
    first.dispose(); expect(test.host.getSnapshot().editableSessionActive).toBe(true);
    await expect(test.invoke(first, 'save')).rejects.toThrow('retired');
    second.dispose(); expect(test.host.getSnapshot().editableSessionActive).toBe(false);
    await expect(test.invoke(second, 'save')).rejects.toThrow('retired');
    expect(test.saveDraft).not.toHaveBeenCalled(); expect(test.prepare).not.toHaveBeenCalled(); expect(test.sign).not.toHaveBeenCalled();
    const returning = await test.attach();
    expect(test.host.getSnapshot().editableSessionActive).toBe(true);
    returning.invalidate(); expect(test.host.getSnapshot().editableSessionActive).toBe(false);
    await expect(test.invoke(returning, 'save')).rejects.toThrow('retired');
    returning.dispose();
    const finalLease = await test.attach(); expect(test.host.getSnapshot().editableSessionActive).toBe(true);
    test.host.dispose(); expect(test.host.getSnapshot().editableSessionActive).toBe(false);
    await expect(test.invoke(finalLease, 'save')).rejects.toThrow('retired');
    finalLease.dispose(); secondEngine.dispose(); test.engine.dispose();
  });

  it('admits a maintained native Screener entry without granting applicant authority', () => {
    const test = fixture(); test.host.dispose(); test.engine.dispose();
    const surfaceUrl = 'urn:test:surface', screenerUrl = 'urn:test:screener';
    const screener = { $formspecScreener: '1.0', url: screenerUrl, version: '1.0.0',
      title: 'Eligibility', items: [{ type: 'field', key: 'eligible', dataType: 'boolean', label: 'Eligible' }],
      evaluation: [{ id: 'route', routes: [{ target: 'surface:intake', when: 'true' }] }] };
    const bundle: BundleExport = { ...test.policy.bundle, manifest: { ...test.policy.bundle.manifest,
      surfaces: [{ url: surfaceUrl }], entrySurface: surfaceUrl, screeners: [{ url: screenerUrl, version: '1.0.0' }] },
      documents: { ...test.policy.bundle.documents, [screenerUrl]: screener,
        [surfaceUrl]: { $formspecSurface: '0.3', id: 'surface', entry: 'screen', routes: [
          { id: 'screen', path: '/', slots: [{ id: 'screen', slotType: 'screener',
            binding: { screenerRef: screenerUrl, allowedTargets: ['surface:intake'] } }] },
          { id: 'intake', path: '/intake', slots: [{ id: 'intake', slotType: 'definition-form', binding: { definitionRef: test.policy.definition.url } }] },
        ] } } };
    const unexecuted = vi.fn(async () => { throw new Error('Unexecuted native Screener port'); });
    const policy: NativePackageSigningHostPolicy = { ...test.policy, bundle,
      screenerEntryGate: { protectedTargets: ['surface:intake'] },
      nativeScreener: { selectionKey: 'fixture-screen', retention: { retain: unexecuted, associate: unexecuted },
        hydration: { hydrate: unexecuted }, context: () => { throw new Error('Unexecuted native Screener owner'); } } };
    const host = createNativePackageSigningHost(policy);
    expect(host.getStartupRoute('/')).toMatchObject({ entryHref: '/', requiresHostState: false, screenerDocuments: [screener] });
    expect(host.getStartupRoute('/intake').screenerDocuments).toBeUndefined();
    expect(host.getStartupRoute('/intake').requiresScreener).toBe(true);
    expect(host.getSnapshot().runtime).toBeUndefined();
    expect(test.saveDraft).not.toHaveBeenCalled(); expect(test.prepare).not.toHaveBeenCalled(); expect(test.sign).not.toHaveBeenCalled();
    expect(unexecuted).not.toHaveBeenCalled();
    host.dispose();
    for (const document of [undefined, { ...screener, version: '2.0.0' }, { ...screener, items: [] }]) {
      const documents = { ...bundle.documents }; delete documents[screenerUrl];
      if (document) documents[screenerUrl] = document;
      expect(() => createNativePackageSigningHost({ ...policy, bundle: { ...bundle,
        documents } })).toThrow('native-entry-screener-unavailable');
    }
  });

  it('refuses a native Screener configuration whose entry Surface has no screener slot', () => {
    const test = fixture(); test.host.dispose(); test.engine.dispose();
    const surfaceUrl = 'urn:test:surface', screenerUrl = 'urn:test:screener';
    const screener = { $formspecScreener: '1.0', url: screenerUrl, version: '1.0.0',
      title: 'Eligibility', items: [{ type: 'field', key: 'eligible', dataType: 'boolean', label: 'Eligible' }],
      evaluation: [{ id: 'route', routes: [{ target: 'surface:intake', when: 'true' }] }] };
    const intake = { id: 'intake', path: '/', slots: [{ id: 'intake', slotType: 'definition-form', binding: { definitionRef: test.policy.definition.url } }] };
    const screen = { id: 'eligibility', path: '/eligibility', slots: [{ id: 'screen', slotType: 'screener',
      binding: { screenerRef: screenerUrl, allowedTargets: ['surface:intake'] } }] };
    const withRoutes = (routes: unknown[]): BundleExport => ({ ...test.policy.bundle, manifest: { ...test.policy.bundle.manifest,
      surfaces: [{ url: surfaceUrl }], entrySurface: surfaceUrl, screeners: [{ url: screenerUrl, version: '1.0.0' }] },
      documents: { ...test.policy.bundle.documents, [screenerUrl]: screener,
        [surfaceUrl]: { $formspecSurface: '0.3', id: 'surface', entry: 'intake', routes } } });
    const unexecuted = vi.fn(async () => { throw new Error('Unexecuted native Screener port'); });
    const policy = (bundle: BundleExport): NativePackageSigningHostPolicy => ({ ...test.policy, bundle,
      screenerEntryGate: { protectedTargets: ['surface:intake'] },
      nativeScreener: { selectionKey: 'fixture-screen', retention: { retain: unexecuted, associate: unexecuted },
        hydration: { hydrate: unexecuted }, context: () => { throw new Error('Unexecuted native Screener owner'); } } });
    // Authored without the screener slot, the Screener could never complete: refused at admission, naming the Surface.
    expect(() => createNativePackageSigningHost(policy(withRoutes([intake]))))
      .toThrow('native-entry-screener-unbound: entry Surface urn:test:surface has no screener slot on any route (intake)');
    // A screener slot on another route of the entry Surface (D1's eligibility route before intake) is admitted.
    const host = createNativePackageSigningHost(policy(withRoutes([intake, screen])));
    expect(host.getStartupRoute('/eligibility').screenerDocuments).toEqual([screener]);
    host.dispose(); expect(unexecuted).not.toHaveBeenCalled();
  });

  it('admits only an exact deployment-pinned image declared at its native Surface slot', () => {
    const test = fixture(); test.host.dispose(); test.engine.dispose();
    const source = 'https://travel.state.gov/example.jpeg';
    const site = { surfaceId: 'surface', routeId: 'photo', slotId: 'example' };
    const binding = { kind: 'image' as const, content: source, alt: 'Official photo example' };
    const surfaceUrl = 'urn:test:surface';
    const bundle: BundleExport = { ...test.policy.bundle, manifest: { ...test.policy.bundle.manifest,
      surfaces: [{ url: surfaceUrl }], entrySurface: surfaceUrl }, documents: { ...test.policy.bundle.documents,
      [surfaceUrl]: { $formspecSurface: '0.2', id: site.surfaceId, entry: site.routeId,
        routes: [{ id: site.routeId, path: '/', slots: [{ id: site.slotId, slotType: 'static-content', binding }] }] } } };
    const staticAssets = [{ kind: 'image' as const, source }, { kind: 'image' as const, source: 'https://travel.state.gov/undeclared.jpeg' }];
    const host = createNativePackageSigningHost({ ...test.policy, bundle, staticAssets });
    const resolver = host.staticAssetResolver!;
    staticAssets[0].source = 'https://other.test/changed.jpeg';
    expect(planStaticContent({ binding, site, staticAssetResolver: resolver }).plan).toMatchObject({ kind: 'image', src: source, alt: binding.alt });
    for (const request of [
      { kind: 'image' as const, source: 'https://other.test/example.jpeg', site },
      { kind: 'image' as const, source: 'http://travel.state.gov/example.jpeg', site },
      { kind: 'image' as const, source: 'data:image/png;base64,eA==', site },
      { kind: 'image' as const, source: 'https://travel.state.gov/undeclared.jpeg', site },
      { kind: 'image' as const, source, site: { ...site, slotId: 'other' } },
      { kind: 'video', source, site },
    ]) expect(resolver(request as Parameters<typeof resolver>[0])).toEqual({ status: 'refused' });
    const absent = createNativePackageSigningHost({ ...test.policy, bundle });
    expect(absent.staticAssetResolver).toBeUndefined();
    expect(planStaticContent({ binding, site }).diagnostics[0].code).toBe('STATIC-IMAGE-SOURCE-REFUSED');
    host.dispose(); absent.dispose(); expect(test.saveDraft).not.toHaveBeenCalled(); expect(test.sign).not.toHaveBeenCalled();
  });

  it('registers only explicit matching modules and keeps sibling review on maintained defaults', async () => {
    const test = fixture(); const lease = await test.prepared(); const loaded = await test.reviewData();
    const data = { ...loaded, response: { ...loaded.response, displayedLocale: { locale: loaded.presentation.locale } } };
    // Spy on the signing review options' one policy-supplied member: a sibling review that reaches it leaked them.
    const producer = vi.fn(canonicalResponseHandoffBytes);
    const host = createNativePackageSigningHost({ ...siblingModulePolicy(test), canonicalResponseHandoffBytes: producer });
    const sibling = host.widgetModules.find(module => module.moduleId === 'x-sibling-review')!;
    const starter = starterWidgetModule('x-sibling-review');
    expect(sibling.contracts).toEqual(starter.contracts);
    expect(Object.keys(sibling.widgets)).toEqual(Object.keys(starter.widgets));
    expect(sibling.widgets.StructuredPanel).toBe(starter.widgets.StructuredPanel);
    expect(Object.isFrozen(host.widgetModules)).toBe(true);
    const copy = Object.fromEntries(RESPONSE_REVIEW_COPY_KEYS.map(key => [key, `copy:${key}`]));
    const renderReview = (moduleId: string) => render(createElement(host.widgetModules.find(module => module.moduleId === moduleId)!.widgets.ResponseReview,
      { moduleId, widgetName: 'ResponseReview', slot: { id: 'review' }, route: { surfaceId: 'surface', routeId: 'review', routeClass: undefined, params: {} },
        headingLevel: 2, admitsTenantTheme: false, config: { copy: { en: copy } }, data, emitAction: () => {} }));
    // Maintained defaults carry no handoff producer, so the sibling's review fails closed without touching the signing one.
    const siblingReview = renderReview('x-sibling-review');
    await screen.findByText(copy.unavailable); expect(producer).not.toHaveBeenCalled(); siblingReview.unmount();
    // Positive control: the same render on the signing module reaches the signing options' producer.
    renderReview(test.policy.moduleId); await vi.waitFor(() => expect(producer).toHaveBeenCalled());
    cleanup(); host.dispose(); lease.dispose(); test.host.dispose(); test.engine.dispose();
  });

  it.each(['missing', 'extra', 'duplicate', 'wrong-version', 'delivery'] as const)('refuses %s module registration or delivery correspondence', mode => {
    const test = fixture(); test.host.dispose(); test.engine.dispose();
    const policy = siblingModulePolicy(test);
    if (mode === 'missing') policy.modules = [test.policy.bundle.manifest.modules![0]];
    if (mode === 'extra') policy.modules = [...policy.modules!, { id: 'x-absent', version: '0.1.0' }];
    if (mode === 'duplicate') policy.modules = [...policy.modules!, policy.modules![0]];
    if (mode === 'wrong-version') policy.modules = [policy.modules![0], { id: 'x-sibling-review', version: '99.0.0' }];
    if (mode === 'delivery') {
      const registry = policy.registryEntries.map(entry => entry.name === 'x-sibling-panel' ? { ...entry,
        widgetShape: { ...entry.widgetShape!, deliveryContractId: 'urn:test:wrong-delivery' } } : entry);
      const changed = structuredClone(policy.bundle);
      changed.documents = { ...changed.documents, 'urn:test:sibling-registry': {
        ...(changed.documents['urn:test:sibling-registry'] as object), entries: registry,
      } };
      policy.bundle = changed; policy.registryEntries = registry;
    }
    expect(() => createNativePackageSigningHost(policy)).toThrow(mode === 'delivery' ? 'native-widget-unadmitted' : 'native-resource-unadmitted');
    expect(test.saveDraft).not.toHaveBeenCalled(); expect(test.sign).not.toHaveBeenCalled();
  });

  it('refuses sibling access to applicant prepared data and action authority', async () => {
    const test = fixture(); test.host.dispose();
    const policy = siblingModulePolicy(test); const host = createNativePackageSigningHost(policy);
    const lease = await host.configureRuntime({ engine: test.engine, definition: policy.definition,
      draftKey: { formUrl: policy.definition.url, formVersion: policy.definition.version }, claim: null, activeLocale: 'en' });
    await test.invoke(lease, 'save'); await test.invoke(lease, 'prepare');
    await vi.waitFor(() => expect(host.getSnapshot().runtime).toBeDefined());
    const descriptor = resolveDataSourceDescriptor(host.bundle.dataSources!, policy.bindings.response)!;
    const request = { descriptor, context: { surfaceId: 'surface', surfaceRef: 'urn:test:surface', routeId: 'review',
      slotId: 'sibling-panel', params: {}, sessionGeneration: host.getSnapshot().generation } };
    expect(await host.getSnapshot().runtime!.dataSourceLoader(request)).toMatchObject({ status: 'unavailable' });
    const admission = policy.controller.roles.sign!; const prepared = host.getSnapshot().controller!.prepared!;
    const result = await host.widgetExecutor({ document: admission.document, actionRef: admission.actionRef, invocationId: 'sibling:sign',
      source: { ...admission.widgetSource!, moduleId: 'x-sibling-review', slotId: 'sibling-panel' },
      responseContext: { inputName: 'response', source: policy.bindings.response, definition: policy.definition, response: prepared.response },
      input: { draftId: prepared.draft.id, draftVersion: prepared.draft.version, responseId: prepared.response.id!,
        responseHash: prepared.draft.responseHash, source: prepared.content.source as never, locale: 'en', signerName: 'Actual signer', consentAccepted: true } });
    expect('invocation' in result ? result.invocation.status : result.status).toBe('failed'); expect(JSON.stringify(result)).toContain('context-mismatch'); expect(test.sign).not.toHaveBeenCalled();
    lease.dispose(); host.dispose(); test.engine.dispose();
  });


  it('admits one selected Definition within a complete five-Definition bundle', () => {
    const test = fixture(); test.host.dispose(); test.engine.dispose();
    const siblings = Array.from({ length: 4 }, (_, index) => ({ ...test.policy.definition, url: `urn:test:sibling-definition:${index}` }));
    const bundle: BundleExport = { ...test.policy.bundle, manifest: { ...test.policy.bundle.manifest,
      definitions: [...test.policy.bundle.manifest.definitions!, ...siblings.map(definition => ({ url: definition.url, version: definition.version }))] },
    documents: { ...test.policy.bundle.documents, ...Object.fromEntries(siblings.map(definition => [definition.url, definition])) } };
    const host = createNativePackageSigningHost({ ...test.policy, bundle });
    expect(host.bundle.definitions.size).toBe(5);
    expect(host.bundle.definitions.get(test.policy.definition.url)).toEqual(test.policy.definition);
    expect(test.saveDraft).not.toHaveBeenCalled(); expect(test.sign).not.toHaveBeenCalled(); host.dispose();
  });

  it.each(['missing', 'duplicate', 'wrong-version', 'different-body'] as const)('refuses a %s selected Definition resource', mode => {
    const test = fixture(); test.host.dispose(); test.engine.dispose();
    const bundle = structuredClone(test.policy.bundle);
    if (mode === 'missing') bundle.manifest.definitions = [];
    if (mode === 'duplicate') bundle.manifest.definitions = [...bundle.manifest.definitions!, bundle.manifest.definitions![0]];
    if (mode === 'wrong-version') bundle.manifest.definitions = [{ url: test.policy.definition.url, version: '99.0.0' }];
    if (mode === 'different-body') bundle.documents = { ...bundle.documents, [test.policy.definition.url]: { ...test.policy.definition, title: 'Different admitted body' } };
    expect(() => createNativePackageSigningHost({ ...test.policy, bundle })).toThrow('native-resource-unadmitted');
    expect(test.saveDraft).not.toHaveBeenCalled(); expect(test.sign).not.toHaveBeenCalled();
  });


  it('initializes qualified submitted state without creating an engine or controller and clears only its draft key', async () => {
    const test = fixture(); test.host.dispose(); test.engine.dispose();
    const locale: LocaleDocument = { $formspecLocale: '2.0', url: 'urn:test:locale:en', version: '1', locale: 'en',
      target: { kind: 'definition', url: test.policy.definition.url }, strings: {} };
    const createEngine = vi.fn(createFormEngine);
    const policy = { ...test.policy, createEngine, locales: [locale], bundle: { ...test.policy.bundle,
      documents: { ...test.policy.bundle.documents, [locale.url!]: locale } } };
    const host = createNativePackageSigningHost(policy);
    const response = { ...test.response, displayedLocale: { url: locale.url, version: locale.version, locale: locale.locale } };
    const draftKey = { formUrl: response.definitionUrl, formVersion: response.definitionVersion };
    const state = { kind: 'submitted' as const, response, draft: { id: 'actual-owned-draft', version: 6 }, subjectRef: 'anon:owner', formVersionId: 'publication' };
    await host.configureSubmittedRuntime({ definition: policy.definition, draftKey, claim: null, state });
    expect(createEngine).not.toHaveBeenCalled(); expect(host.getSnapshot().controller).toBeUndefined();
    expect(host.getSnapshot().runtime).toBeUndefined();
    expect(host.getSnapshot().submitted).toEqual({ recordKind: 'response', referenceNumber: response.id });
    await expect(host.selectLocale('en')).rejects.toThrow();
    await expect(host.configureSubmittedRuntime({ definition: policy.definition, draftKey, claim: null,
      state: { ...state, formVersionId: 'wrong' } })).rejects.toThrow();
    await host.clearDraftAccess(); expect(policy.clearDraftAccess).toHaveBeenCalledWith(draftKey);
    expect(host.getSnapshot().submitted).toBeUndefined(); host.dispose();
    await expect(host.configureSubmittedRuntime({ definition: policy.definition, draftKey, claim: null, state })).rejects.toThrow();
  });
  it.each([false, true])('retains verified ownership through edits and attachment upload with captured-data reload=%s, then owned PATCH and Prepare', async reload => {
    const test = fixture(); test.host.dispose();
    const source = { ref: `${test.policy.definition.url}#/extensions/x-formspec-signing-content/entries/en`, version: '1' };
    const content: SigningContent = { source, locale: 'en', documentId: 'doc', signingIntent: 'urn:test:sign',
      declaration: 'Declaration', affirmationText: 'Affirmation', delegatedSigningNotice: 'Notice', paperAlternative: 'Paper',
      electronicConsent: { text: 'Consent', controlLabel: 'Consent', textRef: 'urn:test:consent', version: '1' } };
    const definition = { ...test.policy.definition, items: [...test.policy.definition.items,
      { key: 'photo', type: 'field' as const, dataType: 'attachment' as const, label: 'Photo' }],
      extensions: { 'x-formspec-signing-content': { version: '1.0' as const, entries: { en: content } } } };
    const locale: LocaleDocument = { $formspecLocale: '2.0', url: 'urn:test:locale:en', version: '1', locale: 'en',
      target: { kind: 'definition', url: definition.url }, strings: {} };
    const document = structuredClone(test.policy.controller.roles.saveInitial!.document);
    document.actions = ['save-initial', 'save-owned', 'prepare'].map(id => ({ id, intent: 'save-draft',
      validation: { profile: id === 'prepare' ? 'on-submit' : 'off', blocking: id === 'prepare' ? 'block-on-error' : 'non-blocking', persistence: id === 'prepare' ? 'complete-response' : 'draft-checkpoint' },
      effects: [{ type: 'serviceRequest', requestRef: id, idempotencyKey: '@invocation.id' }] })) as unknown as ResponseActionsDocument['actions'];
    document['x-formspec-runtime'] = { version: '1.0', requests: document.actions.map(action => {
      return { id: action.id, adapter: 'http-json', successStatuses: [200], request: {
        method: 'PATCH', pathTemplate: '/drafts/{draftId}',
        pathBindings: { draftId: { from: 'input', path: 'draftId' } },
        bodyBindings: { '/canonical_response': { from: 'input', path: 'frozenResponse' }, '/draft_state': { from: 'input', path: 'frozenResponse.data' },
          '/expected_draft_version': { from: 'input', path: 'draftVersion' } } } };
    }) as unknown as NonNullable<ResponseActionsDocument['x-formspec-runtime']>['requests'] };
    const key = { formUrl: definition.url, formVersion: definition.version, subjectRef: 'server-actor' };
    let version = 0; let stored: FormResponse | undefined;
    const view = () => ({ draft_id: 'owned-id', form_version_id: 'publication', subject_ref: 'server-actor', draft_version: version,
      status: 'in_progress', is_initialization_only: !stored, draft_state: stored?.data ?? {}, canonical_response: stored ? structuredClone(stored) : null });
    const transport = recordingFetch(request => {
      if (request.method === 'GET') return jsonResponse(view());
      if (request.method === 'POST') {
        expect(request.url).toBe('https://server.example.test/runtime/forms/form/drafts');
        expect(request.body).toEqual({ form_version_id: 'publication', resume_existing: false });
        expect(version).toBe(0); version = 1; return jsonResponse(view());
      }
      const body = request.body as { canonical_response: FormResponse; expected_draft_version?: number };
      expect(request.method).toBe('PATCH'); expect(body.expected_draft_version).toBe(version);
      stored = structuredClone(body.canonical_response); version++; return jsonResponse(view());
    });
    const metadata = new Map<string, unknown>();
    const cohort = createHttpAdapterCohort({ baseUrl: 'https://server.example.test', fetchImpl: transport.fetch,
      formIdResolver: () => 'form', resumeMetadata: { read: slot => metadata.get(slot), write: (slot, value) => { metadata.set(slot, structuredClone(value)); }, remove: slot => { metadata.delete(slot); } },
      responseSigning: { validateResponse: validateCanonicalFormResponse, validateContent: await loadCanonicalSigningContentValidator(),
        signingProfileDigest: async response => createHash('sha256').update(canonicalResponseSignedPayloadBytes(response)).digest('hex'), keyId: 'unused-sign-key', expectedIssuer: 'https://source.example.test/tenant/workspace/production' } });
    const roles = Object.fromEntries([['saveInitial', 'save-initial'], ['saveOwned', 'save-owned'], ['prepare', 'prepare']].map(([role, actionRef]) =>
      [role, { document, actionRef, requestRef: actionRef, artifactRef: 'urn:test:actions', artifactDigest: `sha256:${'b'.repeat(64)}` }]));
    const policy: NativePackageSigningHostPolicy = { ...test.policy, definition, locales: [locale],
      bundle: { ...test.policy.bundle, documents: { ...test.policy.bundle.documents, [definition.url]: definition, 'urn:test:actions': document, [locale.url!]: locale } },
      controller: { ...test.policy.controller, signing: cohort.responseSigning!, roles, validateResponse: validateCanonicalFormResponse },
      signingContext: () => ({ source, locale: 'en' }), invalidateAuthority: (_reason, actualKey) => { if (actualKey) cohort.invalidateResponseSigningScope!(actualKey); },
      clearDraftAccess: actualKey => cohort.draftStore.delete(actualKey) };
    await cohort.draftStore.initializeDraft!(key, 'publication');
    let host = createNativePackageSigningHost(policy);
    let engine = createFormEngine(definition); engine.loadLocale(locale); engine.setLocale('en'); engine.setValue('fullName', 'Partial');
    let lease = await host.configureRuntime({ engine, definition, draftKey: key, claim: null, activeLocale: 'en' });
    const invoke = async (actionRef: string) => lease.responseActionInvoker({ document, actionRef,
      invocationContext: { invocationId: `node:${actionRef}` }, ports: { dispatchHostEvent: vi.fn(), submit: () => ({
        response: { ...engine.getResponse({ profile: actionRef === 'prepare' ? 'on-submit' : 'off' }), id: test.response.id },
        validationReport: engine.getValidationReport({ profile: actionRef === 'prepare' ? 'on-submit' : 'off' }) }) } });
    await invoke('save-initial'); expect(host.getSnapshot().controller).toMatchObject({ phase: 'saved' }); expect(host.getSnapshot().controller?.saved?.draft.version).toBe(2);
    engine.setValue('fullName', 'Complete'); engine.setValue('fullName', 'Complete edited');
    const attachment = { kind: 'attachment-ref', uri: 'attachment:uploaded', contentType: 'image/png', mimeType: 'image/png',
      filename: 'uploaded.png', size: 17, hash: `sha256:${'c'.repeat(64)}` };
    engine.setValue('photo', attachment);
    if (reload) {
      const capturedData = structuredClone(engine.getResponse({ profile: 'off' }).data);
      lease.dispose(); host.dispose(); engine.dispose();
      const restored = await cohort.draftStore.load(key);
      // An untouched attachment is absent in the saved Response.
      expect(restored?.data).not.toHaveProperty('photo');
      expect(version).toBe(2);
      host = createNativePackageSigningHost(policy);
      engine = createFormEngine(definition); engine.loadLocale(locale); engine.setLocale('en');
      engine.loadResponseData(restored!.data as Parameters<typeof engine.loadResponseData>[0]);
      lease = await host.configureRuntime({ engine, definition, draftKey: key, claim: null, activeLocale: 'en', restoredResponse: restored! });
      engine.loadResponseData(capturedData as Parameters<typeof engine.loadResponseData>[0]);
      expect(engine.getResponse({ profile: 'off' }).data).toEqual(capturedData);
    }
    expect(host.getSnapshot().controller?.owned).toBe(true);
    expect(host.getSnapshot().controller?.saved).toBeUndefined(); expect(host.getSnapshot().runtime).toBeUndefined();
    await invoke('save-owned'); expect(host.getSnapshot().controller?.saved?.draft.version).toBe(3);
    expect(stored!.data.photo).toEqual(attachment);
    expect(transport.requests.filter(request => request.method === 'POST')).toHaveLength(1);
    expect(transport.requests.filter(request => request.method === 'PATCH')).toHaveLength(2);
    await invoke('prepare'); expect(host.getSnapshot().controller?.prepared?.draft.version).toBe(4);
    expect(host.getSnapshot().controller?.prepared?.response).toEqual(stored);
    lease.dispose(); host.dispose(); engine.dispose(); test.engine.dispose();
  });
  it('captures actual localized public form titles without changing authority and retains them across retired leases', async () => {
    const test = fixture(); test.host.dispose();
    test.invalidateAuthority.mockClear();
    const actual = JSON.parse(readFileSync(resolve(process.cwd(), 'tests/fixtures/native-signing-r5/native-bundle.json'), 'utf8')) as BundleExport;
    const resolved = dereferenceBundleExport(actual); const definition = [...resolved.definitions.values()][0];
    const locales = Object.values(actual.documents).filter(document => !!document && typeof document === 'object' && '$formspecLocale' in document) as LocaleDocument[];
    const host = createNativePackageSigningHost({ ...test.policy, bundle: actual, definition, moduleId: actual.manifest.modules![0].id,
      locales, registryEntries: flattenRegistryEntries(resolved.registries).entries, readiness: { instance: 'draftReadiness', readyPath: 'ready', ownedPath: 'owned' },
      controller: { ...test.policy.controller, roles: {} }, bindings: {}, hostEvents: unexecutedHostEvents(actual, definition.url) });
    expect(host.getSnapshot().formTitle).toBe(definition.title);
    const attach = async () => {
      const engine = createFormEngine(definition); for (const document of locales) engine.loadLocale(document); engine.setLocale('en');
      const lease = await host.configureRuntime({ engine, definition, draftKey: { formUrl: definition.url, formVersion: definition.version }, claim: null, activeLocale: 'en' });
      return { engine, lease };
    };
    const first = await attach(); const english = locales.find(document => document.locale === 'en')!.strings['$form.title'];
    const spanish = locales.find(document => document.locale === 'es-US')!.strings['$form.title'];
    expect(host.getSnapshot().formTitle).toBe(english);
    const epoch = host.getSnapshot().sessionGeneration; const delivery = host.getSnapshot().generation;
    const changed = vi.fn(); const unsubscribe = host.subscribe(changed);
    first.engine.setLocale('es-US'); expect(host.getSnapshot().formTitle).toBe(spanish);
    expect(changed).toHaveBeenCalledOnce(); first.engine.setLocale('es-US'); expect(changed).toHaveBeenCalledOnce();
    expect(host.getSnapshot().sessionGeneration).toBe(epoch); expect(host.getSnapshot().generation).toBe(delivery);
    const second = await attach(); expect(host.getSnapshot().formTitle).toBe(english);
    second.engine.setLocale('es-US'); expect(host.getSnapshot().formTitle).toBe(spanish);
    first.engine.setLocale('en'); expect(host.getSnapshot().formTitle).toBe(spanish);
    first.lease.dispose(); first.engine.dispose(); expect(host.getSnapshot().formTitle).toBe(spanish);
    expect(host.getSnapshot().editableSessionActive).toBe(true);
    second.lease.dispose(); second.engine.dispose(); expect(host.getSnapshot().formTitle).toBe(spanish);
    expect(host.getSnapshot().editableSessionActive).toBe(false);
    expect(host.getSnapshot().sessionGeneration).toBe(epoch); expect(host.getSnapshot().generation).toBe(delivery);
    expect(test.invalidateAuthority).not.toHaveBeenCalled(); unsubscribe(); host.dispose(); test.engine.dispose();
  });
  it('refuses foreign scoped host deliveries and widget actions before backing calls', async () => {
    const scope = { surface: { url: 'urn:test:surface', version: '1' }, surfaceId: 'surface', moduleId: 'test',
      route: 'review', ceremonySlot: 'ceremony', reviewSlot: 'review' };
    const test = fixture(false, scope); const lease = await test.prepared(); const snapshot = test.host.getSnapshot();
    const marker = test.host.allocateSurfaceSessionMarker(snapshot.sessionGeneration);
    const visit = test.host.createSurfaceVisit(marker, snapshot.sessionGeneration); visit.activate();
    const ports = visit.bindRuntime();
    const request = { descriptor: resolveDataSourceDescriptor(test.host.bundle.dataSources!, test.policy.bindings.response)!,
      context: { surfaceId: scope.surfaceId, surfaceRef: scope.surface.url, routeId: scope.route, slotId: scope.reviewSlot,
        moduleId: scope.moduleId, widgetName: 'ResponseReview', params: {}, sessionGeneration: marker } };
    const authorize = vi.spyOn(snapshot.runtime!, 'authorizeDataSource');
    const load = vi.spyOn(snapshot.runtime!, 'dataSourceLoader');
    expect(await ports.authorizeDataSource(request)).toMatchObject({ status: 'authorized' });
    expect(await ports.dataSourceLoader(request)).toMatchObject({ status: 'loaded' });
    authorize.mockClear(); load.mockClear();
    for (const key of ['surfaceId', 'surfaceRef', 'routeId', 'slotId', 'moduleId', 'widgetName'] as const) {
      const foreign = { ...request, context: { ...request.context, [key]: 'foreign' } };
      expect(await ports.authorizeDataSource(foreign)).toMatchObject({ status: 'refused' });
      expect(await ports.dataSourceLoader(foreign)).toMatchObject({ status: 'unavailable' });
      expect(ports.dataSourceRevision(foreign)).toBeUndefined();
    }
    expect(authorize).not.toHaveBeenCalled(); expect(load).not.toHaveBeenCalled();
    const role = test.policy.controller.roles.sign!;
    for (const key of ['routeId', 'surfaceRef'] as const) {
      await expect(ports.widgetActionExecutor({ document: role.document, actionRef: role.actionRef, invocationId: 'foreign-act',
        source: { ...role.widgetSource!, slotId: scope.ceremonySlot, route: { ...role.widgetSource!.route, [key]: 'foreign' } },
        input: {} })).rejects.toThrow('native-signing-scope-unadmitted');
    }
    expect(test.sign).not.toHaveBeenCalled();
    visit.dispose(); lease.dispose(); test.host.dispose(); test.engine.dispose();
  });
  it('requires pre-registered maintained Surface markers and retires visits permanently across returns and edits', async () => {
    const test = fixture(); const lease = await test.prepared(); const snapshot = test.host.getSnapshot();
    const app = composeSurfaceApp(test.host.bundle.surfaces);
    const marker = deriveSurfaceRuntimeGeneration({ app, location: '/review', sessionGeneration: test.host.allocateSurfaceSessionMarker(snapshot.sessionGeneration) });
    const visit = test.host.createSurfaceVisit(marker, snapshot.sessionGeneration);
    const ports = visit.bindRuntime();
    const binding = test.policy.bindings.response;
    const descriptor = resolveDataSourceDescriptor(test.host.bundle.dataSources!, binding)!;
    const request = { descriptor, context: { surfaceId: 'surface', surfaceRef: 'urn:test:surface', routeId: 'review', slotId: 'review', moduleId: 'test', widgetName: 'SigningCeremony', params: {}, sessionGeneration: marker } };
    expect(await ports.dataSourceLoader(request)).toMatchObject({ status: 'unavailable' });
    visit.activate(); expect(await ports.dataSourceLoader(request)).toMatchObject({ status: 'loaded', revision: snapshot.controller!.prepared!.draft.version });
    const responseRevision = ports.dataSourceRevision(request);
    const reviewRequest = { ...request, descriptor: resolveDataSourceDescriptor(test.host.bundle.dataSources!, test.policy.bindings.review)! };
    const reviewRevision = ports.dataSourceRevision(reviewRequest); const data = await test.reviewData();
    test.host.reviewOptions.onReviewState!({ status: 'ready', contextIdentity: await responseReviewHash(data), responseHash: data.presentation.responseHash,
      actorRef: data.presentation.actorRef, draft: data.presentation.draft, locale: data.presentation.locale, phase: data.presentation.phase });
    expect(ports.dataSourceRevision(request)).toBe(responseRevision);
    expect(ports.dataSourceRevision(reviewRequest)).not.toBe(reviewRevision);
    expect(await ports.dataSourceLoader(request)).toMatchObject({ status: 'loaded', value: snapshot.controller!.prepared!.response });
    expect(await ports.dataSourceLoader({ ...request, context: { ...request.context, sessionGeneration: snapshot.generation } })).toMatchObject({ status: 'unavailable' });
    visit.dispose(); const returnMarker = deriveSurfaceRuntimeGeneration({ app, location: '/review', sessionGeneration: test.host.allocateSurfaceSessionMarker(snapshot.sessionGeneration) });
    expect(returnMarker).not.toBe(marker);
    const returning = test.host.createSurfaceVisit(returnMarker, snapshot.sessionGeneration); returning.activate();
    expect(await ports.dataSourceLoader(request)).toMatchObject({ status: 'unavailable' });
    const returned = returning.bindRuntime(); expect(await returned.dataSourceLoader(request)).toMatchObject({ status: 'unavailable' });
    const currentRequest = { ...request, context: { ...request.context, sessionGeneration: returnMarker } };
    expect(await returned.dataSourceLoader(currentRequest)).toMatchObject({ status: 'loaded' });
    test.engine.setValue('fullName', 'Edited'); expect(await returned.dataSourceLoader(currentRequest)).toMatchObject({ status: 'unavailable' });
    returning.dispose(); lease.dispose(); test.host.dispose(); test.engine.dispose();
  });
  it.each(['sibling', 'ambiguous', 'version'] as const)('refuses %s language selection without crossing Definition identity', async mode => {
    const test = fixture(); test.host.dispose(); test.engine.dispose();
    test.invalidateAuthority.mockClear();
    const sibling = { ...test.policy.definition, url: 'urn:test:sibling' };
    const en: LocaleDocument = { $formspecLocale: '2.0', url: 'urn:test:locale:en', version: '1', locale: 'en',
      target: { kind: 'definition', url: test.policy.definition.url }, strings: {} };
    const es: LocaleDocument = { ...en, url: 'urn:test:locale:es', locale: 'es', target: { kind: 'definition',
      url: mode === 'sibling' ? sibling.url : test.policy.definition.url, ...(mode === 'version' ? { compatibleVersions: '99.0.0' } : {}) } };
    const locales = [en, es, ...(mode === 'ambiguous' ? [{ ...es, url: 'urn:test:locale:es:duplicate' }] : [])];
    const bundle: BundleExport = { ...test.policy.bundle, manifest: { ...test.policy.bundle.manifest,
      definitions: [...test.policy.bundle.manifest.definitions!, { url: sibling.url, version: sibling.version }] },
      documents: { ...test.policy.bundle.documents, [sibling.url]: sibling, ...Object.fromEntries(locales.map(document => [document.url, document])) } };
    const host = createNativePackageSigningHost({ ...test.policy, bundle, locales }); const engine = createFormEngine(test.policy.definition);
    const lease = await host.configureRuntime({ engine, definition: test.policy.definition,
      draftKey: { formUrl: test.policy.definition.url, formVersion: test.policy.definition.version }, claim: null, activeLocale: 'en' });
    await expect(host.selectLocale('es')).rejects.toThrow('native-locale-unavailable');
    expect(host.getSnapshot().locale).toBe('en'); expect(test.invalidateAuthority).not.toHaveBeenCalled();
    lease.dispose(); host.dispose(); engine.dispose();
  });

  it('keeps selected Locale on a returning lease, while a new session adopts the saved pin', async () => {
    const test = fixture(); test.host.dispose();
    const locales: LocaleDocument[] = ['en', 'es'].map(locale => ({ $formspecLocale: '2.0', url: `urn:test:locale:${locale}`,
      version: '1', locale, target: { kind: 'definition', url: test.policy.definition.url }, strings: {} }));
    const policy = { ...test.policy, locales, bundle: { ...test.policy.bundle,
      documents: { ...test.policy.bundle.documents, ...Object.fromEntries(locales.map(document => [document.url, document])) } } };
    const host = createNativePackageSigningHost(policy);
    const attach = async (activeLocale: string) => {
      const engine = createFormEngine(policy.definition); locales.forEach(document => engine.loadLocale(document));
      engine.setLocale(activeLocale); engine.loadResponseData(test.response.data as Parameters<typeof engine.loadResponseData>[0]);
      const lease = await host.configureRuntime({ engine, definition: policy.definition, draftKey: { formUrl: policy.definition.url, formVersion: policy.definition.version }, claim: null, activeLocale });
      return { engine, lease };
    };
    const first = await attach('en'); await host.selectLocale('es');
    expect(test.saveDraft).not.toHaveBeenCalled(); expect(test.prepare).not.toHaveBeenCalled();
    first.lease.dispose(); first.engine.dispose();
    const returning = await attach('en');
    expect(host.getSnapshot().locale).toBe('es'); expect(returning.engine.getResponse({ profile: 'off' }).displayedLocale?.locale).toBe('es');
    const beforeSave = createNativePackageSigningHost(policy); const oldDraftEngine = createFormEngine(policy.definition);
    locales.forEach(document => oldDraftEngine.loadLocale(document)); oldDraftEngine.setLocale('en');
    const oldDraftLease = await beforeSave.configureRuntime({ engine: oldDraftEngine, definition: policy.definition,
      draftKey: { formUrl: policy.definition.url, formVersion: policy.definition.version }, claim: null, activeLocale: 'en', restoredResponse: test.response });
    expect(beforeSave.getSnapshot().locale).toBe('en');
    oldDraftLease.dispose(); oldDraftEngine.dispose(); beforeSave.dispose();
    const response = { ...returning.engine.getResponse({ profile: 'off' }), id: test.response.id };
    await returning.lease.responseActionInvoker({ document: policy.controller.roles.saveInitial!.document, actionRef: 'save', invocationContext: { invocationId: 'node:locale-save' },
      ports: { dispatchHostEvent: vi.fn(), submit: () => ({ response, validationReport: returning.engine.getValidationReport({ profile: 'on-submit' }) }) } });
    expect(test.saveDraft.mock.calls[0][0].response.displayedLocale?.locale).toBe('es');
    returning.lease.dispose(); returning.engine.dispose(); host.dispose();
    const reloaded = createNativePackageSigningHost(policy); const restoredEngine = createFormEngine(policy.definition);
    locales.forEach(document => restoredEngine.loadLocale(document)); restoredEngine.setLocale('es');
    const restored = await reloaded.configureRuntime({ engine: restoredEngine, definition: policy.definition, draftKey: { formUrl: policy.definition.url, formVersion: policy.definition.version },
      claim: null, activeLocale: 'es', restoredResponse: response });
    expect(reloaded.getSnapshot().locale).toBe('es'); restored.dispose(); restoredEngine.dispose(); reloaded.dispose(); test.engine.dispose();
  });
  it.each(['exact', 'actor', 'publication', 'revision', 'content', 'provider', 'signature', 'retired', 'ambiguous', 'changed read'] as const)('opens only exact owned signed restoration access: %s', async mode => {
    const test = fixture(); test.host.dispose(); test.engine.dispose();
    const content = { source: test.policy.signingContext('en').source, locale: 'en', documentId: 'doc', signingIntent: 'urn:test:sign', declaration: 'Declaration',
      affirmationText: 'Affirmation', delegatedSigningNotice: 'Notice', paperAlternative: 'Paper', electronicConsent: {
        text: 'Consent', controlLabel: 'Consent', textRef: 'urn:test:consent', version: '1' } } satisfies SigningContent;
    // Consistency-only fixture; the composition test separately uses real delegated response evidence.
    const response = { ...test.response, authoredSignatures: [{ signatureProvider: 'urn:test:delegated' }],
      extensions: { 'x-formspec-signing-content': { content } } } as unknown as FormResponse;
    const signed: SignedResponseSigning = { draftKey: { formUrl: response.definitionUrl, formVersion: response.definitionVersion, subjectRef: 'server-actor' },
      response, content, draft: { id: 'owned-id', version: 5, responseHash: await hashResponse(response) }, actor: { id: 'server-actor' },
      evidence: { draft_id: 'owned-id', draft_version: 5, form_version_id: 'publication', subject_ref: 'server-actor', status: 'in_progress', draft_state: response.data, canonical_response: response },
      verification: { mode: 'delegated-service-key', provider: 'urn:test:delegated', keyId: 'key' } };
    if (mode === 'actor') Object.assign(signed.actor, { id: 'foreign' });
    if (mode === 'publication') Object.assign(signed.evidence, { form_version_id: 'foreign' });
    if (mode === 'revision') Object.assign(signed.draft, { version: 6 });
    if (mode === 'content') Object.assign(signed, { content: { ...content, source: { ...content.source, version: 'foreign' } } });
    if (mode === 'provider') Object.assign(signed.verification, { provider: 'foreign' });
    if (mode === 'signature') Object.assign(signed.response, { authoredSignatures: [] });
    const host = createNativePackageSigningHost(test.policy);
    let current = true;
    const guard = () => { if (!current) throw Error('retired'); };
    const opening = host.restoreOwnedDraftAccess(signed, guard, 'signed');
    if (mode === 'retired') current = false;
    if (['exact', 'ambiguous', 'changed read'].includes(mode)) {
      await opening;
      await expect(host.restoreOwnedDraftAccess(signed, guard)).rejects.toThrow();
      const engine = createFormEngine(test.policy.definition); engine.loadResponseData(response.data as Parameters<typeof engine.loadResponseData>[0]);
      try {
        const reread = mode === 'changed read' ? { ...signed, draft: { ...signed.draft, version: 6 }, evidence: { ...signed.evidence, draft_version: 6 } } : signed;
        const restoring = host.configureRuntime({ engine, definition: test.policy.definition, draftKey: signed.draftKey, claim: null,
          activeLocale: 'en', restoredResponse: response, restoredSigning: reread, ...(mode === 'ambiguous' ? { restoredSavedDraft: signed } : {}) });
        if (mode === 'ambiguous') await expect(restoring).rejects.toThrow('ambiguous');
        else if (mode === 'changed read') await expect(restoring).rejects.toThrow('native-owned-restoration-changed');
        else { const lease = await restoring; expect(host.getSnapshot().controller?.signed).toEqual(signed); lease.dispose(); }
      } finally { engine.dispose(); }
    } else await expect(opening).rejects.toThrow();
    expect(test.saveDraft).not.toHaveBeenCalled(); expect(test.prepare).not.toHaveBeenCalled(); expect(test.sign).not.toHaveBeenCalled();
    host.dispose();
  });

  it('restores a qualified unsigned saved handle into a fresh host without another Save', async () => {
    const test = fixture(); const first = await test.attach();
    await test.invoke(first, 'save');
    const saved = test.host.getSnapshot().controller!.saved!;
    first.dispose(); test.engine.dispose(); test.host.dispose();
    const host = createNativePackageSigningHost(test.policy);
    const engine = createFormEngine(test.policy.definition);
    engine.loadResponseData(saved.response.data as Parameters<typeof engine.loadResponseData>[0]);
    const lease = await host.configureRuntime({ engine, definition: test.policy.definition,
      draftKey: saved.draftKey, claim: null, activeLocale: 'en', restoredResponse: saved.response, restoredSavedDraft: saved });
    expect(host.getSnapshot().controller?.saved).toEqual(saved);
    await test.invoke(lease, 'prepare');
    expect(test.saveDraft).toHaveBeenCalledOnce();
    expect(test.prepare).toHaveBeenCalledOnce();
    expect(host.getSnapshot().controller?.phase).toBe('prepared');
    lease.dispose(); engine.dispose(); host.dispose();
  });

  it('refuses late saved-handle adoption after the Prepare-only language lease retires', async () => {
    const test = fixture(); const first = await test.attach(); await test.invoke(first, 'save');
    const saved = structuredClone(test.host.getSnapshot().controller!.saved!);
    first.dispose(); test.host.dispose(); test.engine.dispose();
    const spanish: LocaleDocument = { ...test.policy.locales[0], url: 'urn:test:locale:es', locale: 'es' };
    const locales = [...test.policy.locales, spanish]; const roles = { ...test.policy.controller.roles };
    delete roles.saveInitial; delete roles.saveOwned;
    let hold: Promise<void> | undefined; let release!: () => void;
    const digest = vi.fn(async (response: FormResponse) => { await hold; return hashResponse(response); });
    const host = createNativePackageSigningHost({ ...test.policy, locales,
      bundle: { ...test.policy.bundle, documents: { ...test.policy.bundle.documents, [spanish.url!]: spanish } },
      controller: { ...test.policy.controller, roles, hashResponse: digest } });
    const engine = createFormEngine(test.policy.definition); locales.forEach(document => engine.loadLocale(document)); engine.setLocale('en');
    engine.loadResponseData(saved.response.data as Parameters<typeof engine.loadResponseData>[0]);
    try {
      const lease = await host.configureRuntime({ engine, definition: test.policy.definition, draftKey: saved.draftKey,
        claim: null, activeLocale: 'en', restoredResponse: saved.response, restoredSavedDraft: saved });
      hold = new Promise<void>(resolve => { release = resolve; });
      const changing = host.selectLocale('es');
      await vi.waitFor(() => expect(digest).toHaveBeenCalledTimes(2));
      lease.dispose(); release();
      await expect(changing).rejects.toThrow('native-locale-retired');
      expect(host.getSnapshot().controller?.saved).toBeUndefined();
      expect(test.saveDraft).toHaveBeenCalledOnce(); expect(test.prepare).not.toHaveBeenCalled(); expect(test.sign).not.toHaveBeenCalled();
    } finally { release?.(); host.dispose(); engine.dispose(); }
  });
  it('rejects saved and signed restoration ambiguity before adopting a saved handle', async () => {
    const test = fixture(); const first = await test.attach();
    await test.invoke(first, 'save');
    const saved = test.host.getSnapshot().controller!.saved!;
    first.dispose(); test.engine.dispose(); test.host.dispose();
    const host = createNativePackageSigningHost(test.policy);
    const engine = createFormEngine(test.policy.definition);
    await expect(host.configureRuntime({ engine, definition: test.policy.definition, draftKey: saved.draftKey,
      claim: null, activeLocale: 'en', restoredResponse: saved.response, restoredSavedDraft: saved,
      restoredSigning: saved as unknown as SignedResponseSigning })).rejects.toThrow('ambiguous');
    expect(host.getSnapshot().controller?.saved).toBeUndefined();
    engine.dispose(); host.dispose();
  });

  it('remains unavailable before explicit Save, publishes one prepared revision and retires only the form lease', async () => {
    const test = fixture(); const lease = await test.attach();
    expect(test.host.getSnapshot().runtime).toBeUndefined(); expect(lease.semanticControlScope?.responseId).toBe(test.response.id);
    const sessionGeneration = test.host.getSnapshot().sessionGeneration;
    await test.invoke(lease, 'save'); await test.invoke(lease, 'prepare');
    await vi.waitFor(() => expect(test.host.getSnapshot().runtime).toBeDefined());
    const revision = test.host.getSnapshot().controller!.prepared!.draft.version;
    expect(test.host.getSnapshot().sessionGeneration).toBe(sessionGeneration);
    for (const name of Object.keys(test.policy.bindings)) expect(await test.load(name)).toMatchObject({ status: 'loaded', recordId: 'owned-id', revision });
    lease.dispose(); test.engine.dispose();
    expect(test.host.getSnapshot().controller?.prepared).toBeDefined(); expect(test.invalidateAuthority).not.toHaveBeenCalled();
    await expect(test.invoke(lease, 'save')).rejects.toThrow('retired'); test.host.dispose();
  });
  it('rejects a dedicated Prepare path aliased to application lifecycle readiness', () => {
    const test = fixture(); test.host.dispose();
    Object.assign(test.policy.definition.instances!.readiness.data!, { canStart: false, started: false, persistentSaving: false });
    test.policy.applicationReadiness = { instance: 'readiness', canStartPath: 'canStart', startedPath: 'started', persistentSavingPath: 'persistentSaving' };
    test.policy.controller.roles.startApplication = { ...test.policy.controller.roles.saveInitial! };
    test.policy.controller.applicationLifecycle = { capabilities: { earlyCaseCreation: true, persistentSaving: true, formVersionId: test.policy.publication.formVersionId },
      load: vi.fn(async () => undefined), start: vi.fn(async () => { throw new Error('unused'); }) };
    test.policy.readiness.prepareReadyPath = 'canStart';
    expect(() => createNativePackageSigningHost(test.policy)).toThrow('native-prepare-readiness-unadmitted'); test.engine.dispose();
  });
  it.each(['missing', 'non-boolean', 'read-only', 'colliding'] as const)('rejects a %s dedicated Prepare readiness path', async mode => {
    const test = fixture(); test.host.dispose(); test.policy.readiness.prepareReadyPath = mode === 'colliding' ? 'ready' : 'prepareReady';
    if (mode !== 'missing') Object.assign(test.policy.definition.instances!.readiness.data!, { prepareReady: mode === 'non-boolean' ? 'false' : false });
    if (mode === 'read-only') test.policy.definition.instances!.readiness.readonly = true;
    expect(() => createNativePackageSigningHost(test.policy)).toThrow('readiness'); test.engine.dispose();
  });
  it('captures labels and keeps readiness scratch outside Response answers without a recreation loop', async () => {
    const test = fixture(); const lease = await test.prepared();
    const review = await test.reviewData(); expect(review.presentation.fields.fullName.label).toBe('Full name');
    expect(review.response.data).toEqual(test.response.data); expect(review.response.data).not.toHaveProperty('readiness');
    test.engine.setInstanceValue('readiness', 'owned', false);
    expect(test.invalidateAuthority).not.toHaveBeenCalled(); expect(test.prepare).toHaveBeenCalledOnce();
    lease.dispose(); test.host.dispose(); test.engine.dispose();
  });
  it('accepts only complete current review identity and preserves generation when readiness changes', async () => {
    const test = fixture(); const lease = await test.prepared(); const data = await test.reviewData();
    const generation = test.host.getSnapshot().generation;
    const state = { status: 'ready' as const, responseHash: data.presentation.responseHash, actorRef: data.presentation.actorRef,
      draft: data.presentation.draft, locale: data.presentation.locale, phase: data.presentation.phase, contextIdentity: await responseReviewHash(data) };
    test.host.reviewOptions.onReviewState!({ ...state, actorRef: 'other' });
    expect(await test.load('review')).toMatchObject({ value: { state: { status: 'pending' } } });
    test.host.reviewOptions.onReviewState!(state);
    expect(await test.load('review')).toMatchObject({ value: { state: { status: 'ready' } } });
    expect(test.host.getSnapshot().generation).toBe(generation);
    lease.dispose(); test.host.dispose(); test.engine.dispose();
  });
  it('fences genuine answer edits synchronously while preserving the owned branch and requiring new Save', async () => {
    const test = fixture(); const lease = await test.prepared(); const old = test.host.getSnapshot().runtime!;
    const sessionGeneration = test.host.getSnapshot().sessionGeneration;
    test.engine.setValue('fullName', 'Changed answer');
    expect(test.host.getSnapshot().sessionGeneration).toBeGreaterThan(sessionGeneration);
    expect(test.invalidateAuthority).toHaveBeenCalledWith('edit', { formUrl: test.policy.definition.url, formVersion: test.policy.definition.version }); expect(test.host.getSnapshot().runtime).toBeUndefined();
    expect(test.host.getSnapshot().controller?.owned).toBe(true);
    expect(test.host.getSnapshot().editableSessionActive).toBe(true);
    expect(test.host.getSnapshot().controller?.prepared).toBeUndefined();
    lease.dispose(); test.host.dispose(); test.engine.dispose(); expect(old).toBeDefined();
  });
  it('keeps completed unsigned review ready through the Sign phase and publishes a distinct signed review', async () => {
    const test = fixture(); const lease = await test.prepared(); const data = await test.reviewData();
    test.host.reviewOptions.onReviewState!({ status: 'ready', contextIdentity: await responseReviewHash(data),
      responseHash: data.presentation.responseHash, actorRef: data.presentation.actorRef, draft: data.presentation.draft,
      locale: data.presentation.locale, phase: data.presentation.phase });
    const prepared = test.host.getSnapshot().controller!.prepared!;
    const admission = test.policy.controller.roles.sign!;
    const result = await test.host.widgetExecutor({ document: admission.document, actionRef: admission.actionRef, invocationId: 'widget:sign',
      source: admission.widgetSource!, responseContext: { inputName: 'response', source: { catalogRef: 'urn:test:catalog', sourceRef: 'host:response' },
        definition: test.policy.definition, response: prepared.response }, input: { draftId: prepared.draft.id, draftVersion: prepared.draft.version,
        responseId: prepared.response.id!, responseHash: prepared.draft.responseHash, source: prepared.content.source as never,
        locale: 'en', signerName: 'Actual signer', consentAccepted: true } });
    expect('invocation' in result ? result.invocation.status : result.status).toBe('completed');
    expect(test.sign).toHaveBeenCalledOnce();
    await vi.waitFor(async () => expect((await test.reviewData()).presentation.phase).toBe('before-submit'));
    expect(await test.load('review')).toMatchObject({ value: { state: { status: 'pending' } } });
    const signed = test.host.getSnapshot().controller!.signed;
    const sessionGeneration = test.host.getSnapshot().sessionGeneration;
    await expect(test.host.selectLocale('es')).rejects.toThrow('native-locale-frozen');
    expect(test.host.getSnapshot().controller!.signed).toEqual(signed);
    expect(test.host.getSnapshot().sessionGeneration).toBe(sessionGeneration);
    expect(test.host.getSnapshot().locale).toBe('en'); expect(test.invalidateAuthority).not.toHaveBeenCalled();
    lease.dispose(); test.host.dispose(); test.engine.dispose();
  });
  it('refuses unadmitted scratch, action artifacts and module owners before engine or service use', () => {
    const test = fixture();
    expect(() => createNativePackageSigningHost({ ...test.policy, readiness: { ...test.policy.readiness, ownedPath: 'missing' } })).toThrow('readiness');
    expect(() => createNativePackageSigningHost({ ...test.policy, moduleId: 'other' })).toThrow('resource');
    const roles = { ...test.policy.controller.roles, prepare: { ...test.policy.controller.roles.prepare!, artifactRef: 'urn:other' } };
    expect(() => createNativePackageSigningHost({ ...test.policy, controller: { ...test.policy.controller, roles } })).toThrow('action');
    expect(test.saveDraft).not.toHaveBeenCalled(); test.host.dispose(); test.engine.dispose();
  });
  it('selects restored or new UUIDv7 Response identity only after actual hydration without creating a session', async () => {
    const test = fixture(); const host = createNativePackageSigningHost({ ...test.policy, responseId: undefined });
    expect(host.getSnapshot().controller).toBeUndefined(); expect(test.saveDraft).not.toHaveBeenCalled();
    const restored = await host.configureRuntime({ engine: test.engine, definition: test.policy.definition, draftKey: { formUrl: test.policy.definition.url, formVersion: test.policy.definition.version },
      claim: null, activeLocale: 'en', restoredResponse: { ...test.response, id: 'retained-id' } });
    expect(restored.semanticControlScope?.responseId).toBe('retained-id'); expect(host.getSnapshot().controller?.owned).toBe(true);
    restored.dispose(); host.dispose();
    const freshHost = createNativePackageSigningHost({ ...test.policy, responseId: undefined });
    const fresh = await freshHost.configureRuntime({ engine: test.engine, definition: test.policy.definition, draftKey: { formUrl: test.policy.definition.url, formVersion: test.policy.definition.version }, claim: null, activeLocale: 'en' });
    expect(isUuidV7IdempotencyKey(fresh.semanticControlScope!.responseId)).toBe(true); expect(test.saveDraft).not.toHaveBeenCalled();
    fresh.dispose(); freshHost.dispose(); test.host.dispose(); test.engine.dispose();
  });
  it('detaches admitted policy metadata and private runtime scope from caller mutation', async () => {
    const test = fixture();
    test.policy.readiness.ownedPath = 'unadmitted'; test.policy.publication.formVersionId = 'other';
    test.policy.controller.roles.saveInitial!.actionRef = 'other';
    const key = { formUrl: test.policy.definition.url, formVersion: test.policy.definition.version };
    const lease = await test.host.configureRuntime({ engine: test.engine, definition: test.policy.definition, draftKey: key, claim: null, activeLocale: 'en' });
    key.formUrl = 'urn:other';
    const original = Object.values(test.policy.bundle.documents).find(document => !!document && typeof document === 'object' && '$formspecResponseActions' in document) as ResponseActionsDocument;
    await lease.responseActionInvoker({ document: original, actionRef: 'save', invocationContext: { invocationId: 'node:save' },
      ports: { dispatchHostEvent: vi.fn(), submit: () => ({ response: test.response, validationReport: test.engine.getValidationReport({ profile: 'on-submit' }) }) } });
    expect(test.saveDraft).toHaveBeenCalledOnce();
    expect(test.saveDraft.mock.calls[0][0].formVersionId).toBe('publication');
    expect(test.saveDraft.mock.calls[0][0].draftKey.formUrl).toBe(test.policy.definition.url);
    expect(test.engine.getInstanceData('readiness', 'owned')).toBe(true);
    lease.dispose(); test.host.dispose(); test.engine.dispose();
  });
  it('captures attachment request pins before asynchronous bytes and ignores later caller changes', async () => {
    const test = fixture(true); const lease = await test.prepared(); const data = await test.reviewData();
    const request = { ...data, path: 'fullName', descriptor: data.response.data.fullName as never };
    let finish!: (blob: Blob) => void; test.read.mockImplementation(async () => new Promise(resolve => { finish = resolve; }));
    const pending = test.host.reviewOptions.readAttachment!(request, { signal: new AbortController().signal });
    request.presentation.actorRef = 'other'; request.path = 'other';
    finish(new Blob(['actual bytes'])); await expect(pending).resolves.toBeInstanceOf(Blob);
    expect(test.assertOwner).toHaveBeenLastCalledWith({ formUrl: test.policy.definition.url, formVersion: test.policy.definition.version }, 'server-actor');
    lease.dispose(); test.host.dispose(); test.engine.dispose();
  });
  it('clears only the captured posthydrate draft through the supplied owner after immediate fencing', async () => {
    const test = fixture(); const lease = await test.prepared();
    let finish!: () => void; const clear = test.policy.clearDraftAccess as ReturnType<typeof vi.fn>;
    clear.mockImplementation(async () => new Promise<void>(resolve => { finish = resolve; }));
    const pending = test.host.clearDraftAccess();
    expect(test.host.getSnapshot().runtime).toBeUndefined(); expect(test.invalidateAuthority).toHaveBeenCalledWith('clear', { formUrl: test.policy.definition.url, formVersion: test.policy.definition.version });
    expect(test.host.getSnapshot().editableSessionActive).toBe(false);
    expect(clear).toHaveBeenCalledWith({ formUrl: test.policy.definition.url, formVersion: test.policy.definition.version });
    finish(); await pending;
    await expect(test.host.configureRuntime({ engine: test.engine, definition: test.policy.definition, draftKey: { formUrl: test.policy.definition.url }, claim: null, activeLocale: 'en' })).rejects.toThrow('refused');
    lease.dispose(); test.host.dispose(); test.engine.dispose();
  });
  it('admits the unchanged r5 maintained Registry and refuses a widened ResponseReview widget shape', () => {
    const test = fixture();
    const actual = JSON.parse(readFileSync(resolve(process.cwd(), 'tests/fixtures/native-signing-r5/native-bundle.json'), 'utf8')) as BundleExport;
    const resolved = dereferenceBundleExport(actual);
    const policy = { ...test.policy, bundle: actual, moduleId: actual.manifest.modules![0].id, definition: [...resolved.definitions.values()][0],
      locales: Object.values(actual.documents).filter(document => !!document && typeof document === 'object' && '$formspecLocale' in document) as LocaleDocument[],
      registryEntries: flattenRegistryEntries(resolved.registries).entries,
      readiness: { instance: 'draftReadiness', readyPath: 'ready', ownedPath: 'owned' }, controller: { ...test.policy.controller, roles: {} }, bindings: {}, hostEvents: unexecutedHostEvents(actual, [...resolved.definitions.values()][0].url) };
    const host = createNativePackageSigningHost(policy); host.dispose();
    const changed = structuredClone(actual);
    const registry = Object.values(changed.documents).find(document => !!document && typeof document === 'object' && '$formspecRegistry' in document) as unknown as { entries: { widgetShape?: { widgetName: string; props: object } }[] };
    const entry = registry.entries.find(entry => entry.widgetShape?.widgetName === 'ResponseReview')!;
    entry.widgetShape!.props = {};
    expect(() => createNativePackageSigningHost({ ...policy, bundle: changed, registryEntries: flattenRegistryEntries(dereferenceBundleExport(changed).registries).entries })).toThrow('widget');
    test.host.dispose(); test.engine.dispose();
  });
  it('refuses a changed descriptor path before attachment I/O and fences a pending valid read after Clear', async () => {
    const test = fixture(true);
    const lease = await test.prepared(); const data = await test.reviewData();
    const request = { ...data, path: 'fullName', descriptor: data.response.data.fullName as never };
    await expect(test.host.reviewOptions.readAttachment!({ ...request, path: 'other' }, { signal: new AbortController().signal })).rejects.toThrow('refused');
    expect(test.read).not.toHaveBeenCalled();
    let finish!: (blob: Blob) => void; test.read.mockImplementation(async () => new Promise(resolve => { finish = resolve; }));
    const pending = test.host.reviewOptions.readAttachment!(request, { signal: new AbortController().signal });
    lease.invalidate(); finish(new Blob(['late'])); await expect(pending).rejects.toThrow('obsolete');
    expect(test.invalidateAuthority).toHaveBeenCalledWith('clear', { formUrl: test.policy.definition.url, formVersion: test.policy.definition.version }); lease.dispose(); test.host.dispose(); test.engine.dispose();
  });
  it('captures indexed repeats and Locale option labels through public engine views', () => {
    const definition = { ...sampleFormDefinition, items: [{ key: 'rows', type: 'group' as const, label: 'Rows', repeatable: true,
      children: [{ key: 'choice', type: 'field' as const, dataType: 'choice' as const, label: 'Choice', options: [{ value: 'a', label: 'Option A' }] }] }] };
    const engine = createFormEngine(definition); engine.loadLocale({ $formspecLocale: '2.0', url: 'urn:test:locale', version: '1', locale: 'es', target: { kind: 'definition', url: definition.url }, strings: { 'rows.label': 'Filas', 'choice.label': 'Elección', 'choice.options.a.label': 'Opción A' } }); engine.setLocale('es'); engine.loadResponseData({ rows: [{ choice: 'a' }, { choice: 'a' }] });
    const fields = captureFields(engine, { ...sampleFormResponse, data: { rows: [{ choice: 'a' }, { choice: 'a' }] } });
    expect(fields['rows[1].choice']).toEqual({ label: 'Elección', options: [{ value: 'a', label: 'Opción A' }] }); expect(fields.rows.label).toBe('Filas'); engine.dispose();
  });
  it('preserves native label and field refusal errors through the maintained capture helper', () => {
    const engine = createFormEngine(sampleFormDefinition);
    try {
      const labels = vi.spyOn(engine, 'getItemLabelSignal').mockReturnValue(undefined);
      expect(() => captureFields(engine, sampleFormResponse)).toThrow('native-review-label-unavailable');
      labels.mockRestore();
      vi.spyOn(engine, 'getFieldVM').mockReturnValue(undefined);
      expect(() => captureFields(engine, sampleFormResponse)).toThrow('native-review-field-unavailable');
    } finally { engine.dispose(); }
  });
  it('propagates engine reader failures without publishing replacement metadata', () => {
    const engine = createFormEngine(sampleFormDefinition);
    try {
      const refusal = new Error('source-options-unavailable');
      vi.spyOn(engine, 'getFieldVM').mockImplementation(() => { throw refusal; });
      expect(() => captureFields(engine, sampleFormResponse)).toThrow(refusal);
    } finally { engine.dispose(); }
  });
  it('refuses malformed retained repeat rows through the maintained traversal', () => {
    const definition = { ...sampleFormDefinition, items: [{ key: 'rows', type: 'group' as const, label: 'Rows', repeatable: true,
      children: [{ key: 'choice', type: 'field' as const, dataType: 'choice' as const, label: 'Choice' }] }] };
    const engine = createFormEngine(definition);
    try {
      expect(() => captureFields(engine, { ...sampleFormResponse, data: { rows: [null] } })).toThrow('response-review-data-invalid');
    } finally { engine.dispose(); }
  });
});

// A neutral resource action must reach its explicit capability, while signing roles keep their controller.
describe('native authored host event routing', () => {
  function eventFixture() {
    const test = fixture(); test.host.dispose();
    const document = structuredClone(test.policy.controller.roles.saveInitial!.document);
    document.actions.push({ id: 'refresh-resource', intent: 'review', validation: { profile: 'off', blocking: 'non-blocking', persistence: 'none' }, effects: [{ type: 'hostEvent', eventName: 'resource-refresh' }] });
    test.policy.bundle = { ...test.policy.bundle, documents: { ...test.policy.bundle.documents, 'urn:test:actions': document } };
    for (const role of Object.values(test.policy.controller.roles)) role!.document = document;
    const handle = vi.fn<NonNullable<NativePackageSigningHostPolicy['hostEvents']>[number]['handle']>(async () => {});
    test.policy.hostEvents = [{ artifactRef: 'urn:test:actions', actionRef: 'refresh-resource', eventName: 'resource-refresh', handle }];
    const host = createNativePackageSigningHost(test.policy);
    return { ...test, host, document, handle };
  }
  it('routes an exact generic event to the configured capability instead of the signing controller', async () => {
    const test = eventFixture(); const runtime = hostRuntime(test);
    const result = await (await runtime).responseActionInvoker({ document: test.document, actionRef: 'refresh-resource', ports: {
      dispatchHostEvent: vi.fn(), submit: () => ({ response: test.response, validationReport: test.engine.getValidationReport({ profile: 'off' }) }) } });
    expect(result).toMatchObject({ status: 'completed' }); expect(test.handle).toHaveBeenCalledOnce(); expect(test.saveDraft).not.toHaveBeenCalled(); test.host.dispose();
  });
  it('refuses a saved-facts refresh with no current owned saved candidate', async () => {
    const test = eventFixture(); test.handle.mockImplementation(async context => { await context.refreshSavedFacts(); });
    await expect((await hostRuntime(test)).responseActionInvoker({ document: test.document, actionRef: 'refresh-resource', ports: {
      dispatchHostEvent: vi.fn(), submit: () => ({ response: test.response, validationReport: test.engine.getValidationReport({ profile: 'off' }) }) } })).rejects.toThrow('native-host-event-handler-failed'); expect(test.saveDraft).not.toHaveBeenCalled(); test.host.dispose();
  });
  function hostRuntime(test: ReturnType<typeof eventFixture>) {
    return test.host.configureRuntime({ engine: test.engine, definition: test.policy.definition, draftKey: { formUrl: test.policy.definition.url, formVersion: test.policy.definition.version }, claim: null, activeLocale: 'en' });
  }
});

// Neutral lifetime tests use public engines and, where selected, the actual task adapter
// with an explicitly mocked receipt verifier; they do not qualify Source proof accuracy.
describe('explicit reviewed-candidate facts renewal', () => {
  function nativeFixture(currentCheck = false, lifetimeMilliseconds = 90_000, reportsLifetime = true, actualTaskAdapter = false, actualTaskCompletion = false) {
    let now = 0; let data = { qualified: true, evidenceRef: 'proof-one' }; let refuse = false;
    let hold: Promise<void> | undefined; let activeGeneration = 0;
    let runId = 'fresh-run-original';
    let taskAdapter: HttpTaskCandidateHydration | undefined;
    let taskSaved: SavedResponseDraft;
    let taskTemplate: Awaited<ReturnType<typeof hydrationFixture>>;
    let authorityRetired = false;
    const taskPosts = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => Response.json({ taskId: taskSelection.taskId, processId: taskSelection.processId, outcome: 'completed', newStatus: 'submitted', occurredAt: '2026-10-13T12:00:00Z' },
      { headers: { 'cache-control': 'private, no-store' } }));
    const taskSelection = { processId: 'urn:wos:default_process_01hw7rm71vfay8vvw14d2pf2db', taskId: 'urn:wos:default_process_01hw7rm71vfay8vvw14d2pf2db/tasks/neutral-correction', definitionUrl: sampleFormDefinition.url, definitionVersion: sampleFormDefinition.version };
    const taskAssociation = { version: 1 as const, associationHash: `sha256:${'b'.repeat(64)}`, taskBindingHash: `sha256:${'c'.repeat(64)}` };
    const qualify = vi.fn(async (saved: SavedResponseDraft, lifetime: { assertCurrent: () => void }) => {
      if (actualTaskAdapter) {
        if (!taskAdapter) {
          taskTemplate = await hydrationFixture();
          const definition = test.policy.definition;
          const selection = { ...taskTemplate.config.selection.evaluationSelection, formId: 'form', formVersionId: 'publication',
            definitionUrl: definition.url!, definitionVersion: definition.version, definitionHash: await computeJcsSha256Digest(definition), requiredSources: ['urn:test:facts'] };
          taskAdapter = new HttpTaskCandidateHydration({ ...taskTemplate.config, definition, selection,
            formVersionHash: taskTemplate.config.selection.formVersionHash, taskDraft: taskAssociation, subjectRef: 'server-actor',
            identity: taskTemplate.input.identity, assertCurrent() { if (authorityRetired) throw new Error('test task authority retired'); }, elapsedNow: () => now,
            receiptVerifier: { verify: async () => ({ validForMilliseconds: lifetimeMilliseconds }) },
            fetchImpl: async () => {
              if (refuse) throw new Error('Source refusal');
              const owner = { ...taskTemplate.view.owner, subjectRef: 'server-actor', authenticated: { ...taskTemplate.view.owner.authenticated!, subjectRef: 'server-actor' } };
              const request = { operation: 'hydrate' as const, scope: selection.scope, owner, selection,
                formVersionHash: taskTemplate.config.selection.formVersionHash, draftId: taskSaved.draft.id,
                draftVersion: taskSaved.draft.version, candidateHash: await computeJcsSha256Digest(taskSaved.response), sources: { facts: 'urn:test:facts' } };
              return Response.json({ ...taskTemplate.view, ...request, requestHash: await computeJcsSha256Digest(request),
                results: [{ ...taskTemplate.view.results[0], sourceRef: 'urn:test:facts', data: structuredClone(data), dataHash: await computeJcsSha256Digest(data) }] },
                { headers: { 'cache-control': 'no-store' } });
            } }, { signal: new AbortController().signal, assertCurrent() {} });
        }
        taskSaved = saved;
        return taskAdapter.qualifySaved(saved, { signal: new AbortController().signal, assertCurrent: lifetime.assertCurrent });
      }
      const issuedData = structuredClone(data); const deadline = now + lifetimeMilliseconds; const generation = ++activeGeneration;
      await hold; lifetime.assertCurrent(); if (refuse) throw new Error('Source refusal');
      const view = { version: 1, purpose: 'formspec.instance.hydrate', operation: 'hydrate',
        scope: {}, owner: { subjectRef: saved.actor.id }, selection: { definitionUrl: saved.response.definitionUrl, definitionVersion: saved.response.definitionVersion },
        sources: { facts: 'urn:test:facts' }, draftId: saved.draft.id, draftVersion: saved.draft.version,
        candidateHash: await computeJcsSha256Digest(saved.response), formVersionHash: 'test-form',
        results: [{ status: 'qualified', instanceName: 'facts', sourceRef: 'urn:test:facts', data: issuedData,
          issuedAt: String(now), expiresAt: String(deadline), evidenceRef: String(now), dataHash: 'test' }] } as unknown as HydratedEvaluationCandidate['view'];
      const current = () => { lifetime.assertCurrent(); if (generation !== activeGeneration) throw new Error('facts-generation-retired'); };
      const check = () => { current(); if (now >= deadline) throw new Error('worker-expired'); };
      return { view, ...(currentCheck && saved.response.authoredSignatures?.length ? { nativeCurrentCheck: { selectionHash: `sha256:${'a'.repeat(64)}`, runId, runRevision: 1 } } : {}), assertCurrent: check, assertReady: check, ...(reportsLifetime ? { remainingMilliseconds: () => { current(); return Math.max(0, deadline - now); } } : {}), refreshRequired: () => { current(); return now >= deadline; } };
    });
    const test = fixture(true, undefined, policy => {
      policy.definition.binds = [{ path: 'fullName', constraint: "@instance('facts').qualified", constraintMessage: 'Photo needs correction' }];
      policy.definition.instances!.facts = { readonly: true, source: 'urn:test:facts', schema: { qualified: 'boolean', evidenceRef: 'string' } };
      Object.assign(policy.readiness, { prepareReadyPath: 'prepareReady' });
      Object.assign(policy.definition.instances!.readiness.data!, { prepareReady: false });
      policy.candidateHydration = { qualifySaved: qualify, retireFacts: () => taskAdapter?.retireFacts(), dispose: () => taskAdapter?.dispose() };
      if (actualTaskAdapter) {
        for (const port of ['saveDraft', 'prepare'] as const) {
          const original = policy.controller.signing[port];
          Object.assign(policy.controller.signing, { [port]: async (...args: Parameters<typeof original>) => {
            const saved = await (original as (...inputs: Parameters<typeof original>) => Promise<SavedResponseDraft>)(...args);
            return { ...saved, evidence: { ...saved.evidence, taskDraft: taskAssociation } };
          } });
        }
      }
      if (currentCheck) policy.buildHandoff = async response => ({ ...sampleIntakeHandoff,
        definitionRef: { url: response.definitionUrl, version: response.definitionVersion },
        responseRef: `response:${response.id}`, responseHash: `sha256:${await hashResponse(response)}`, subjectRef: 'server-actor',
        extensions: { 'x-formspec-response': response } });
      const signRole = policy.controller.roles.sign!;
      const document = signRole.document;
      const saveRole = policy.controller.roles.saveInitial!;
      document.actions.push({ ...structuredClone(document.actions.find(action => action.id === 'save')!), id: 'save-owned',
        effects: [{ type: 'serviceRequest', requestRef: 'save-owned', idempotencyKey: '@invocation.id' }] });
      document['x-formspec-runtime']!.requests.push({ ...structuredClone(document['x-formspec-runtime']!.requests.find(request => request.id === 'save')!), id: 'save-owned' });
      policy.controller.roles.saveOwned = { ...saveRole, actionRef: 'save-owned', requestRef: 'save-owned' };
      const signAction = document.actions.find(action => action.id === 'sign')!;
      document.actions.push({ ...structuredClone(signAction), id: 'submit', effects: [{ type: 'serviceRequest', requestRef: 'submit', idempotencyKey: '@invocation.id' }] });
      const request = document['x-formspec-runtime']!.requests.find(request => request.id === 'sign')!;
      document['x-formspec-runtime']!.requests.push({ ...structuredClone(request), id: 'submit', request: { ...request.request, pathTemplate: '/drafts/{draftId}/submit' } });
      policy.controller.roles.submit = { ...signRole, actionRef: 'submit', requestRef: 'submit', widgetSource: { ...signRole.widgetSource!, outputName: 'submit' } };
      if (actualTaskCompletion) {
        const submitRequest = document['x-formspec-runtime']!.requests.find(request => request.id === 'submit')!;
        submitRequest.request = { method: 'POST', pathTemplate: '/api/v1/tasks/{taskId}/response',
          pathBindings: { taskId: { from: 'input', path: 'taskId' } },
          bodyDefaults: { definitionUrl: taskSelection.definitionUrl, definitionVersion: taskSelection.definitionVersion },
          bodyBindings: { '/response': { from: 'input', path: 'frozenResponse' }, '/signedDraft': { from: 'input', path: 'signedDraft' } } };
        policy.controller.completion = createTaskResponseCompletion({ selection: taskSelection,
          transport: new HttpTaskCompletion({ baseUrl: 'https://neutral-wos.test', selection: taskSelection, accessToken: 'neutral-token',
            assertCurrentAuth: () => { if (authorityRetired) throw new Error('test task authority retired'); }, fetchImpl: taskPosts }) });
        const originalSign = policy.controller.signing.sign;
        policy.controller.signing.sign = async input => {
          const signed = await originalSign(input);
          return { ...signed, evidence: { ...signed.evidence, taskDraft: { ...taskAssociation, signedDraft: {
            draftId: signed.draft.id, expectedSignedDraftVersion: signed.draft.version,
            expectedSignedResponseHash: `sha256:${signed.draft.responseHash}`,
            associationHash: taskAssociation.associationHash, taskBindingHash: taskAssociation.taskBindingHash } } } };
        };
      }


    }, actualTaskAdapter ? 'server-actor' : undefined);
    const assent = async () => {
      const review = await test.reviewData();
      test.host.reviewOptions.onReviewState!({ status: 'ready', contextIdentity: await responseReviewHash(review),
        responseHash: review.presentation.responseHash, actorRef: review.presentation.actorRef,
        draft: review.presentation.draft, locale: review.presentation.locale, phase: review.presentation.phase });
    };
    const sign = async (invocationId = 'renewed-sign') => {
      const prepared = test.host.getSnapshot().controller!.prepared!; const admission = test.policy.controller.roles.sign!;
      const result = await test.host.widgetExecutor({ document: admission.document, actionRef: admission.actionRef, invocationId,
        source: admission.widgetSource!, responseContext: { inputName: 'response', source: { catalogRef: 'urn:test:catalog', sourceRef: 'host:response' },
          definition: test.policy.definition, response: prepared.response }, input: { draftId: prepared.draft.id, draftVersion: prepared.draft.version,
          responseId: prepared.response.id!, responseHash: prepared.draft.responseHash, source: prepared.content.source as never,
          locale: 'en', signerName: 'Actual signer', consentAccepted: true } });
      return 'invocation' in result ? result.invocation : result;
    };
    const cleanup = () => { test.host.dispose(); test.engine.dispose(); test.replacements.forEach(engine => engine.dispose()); };
    return { ...test, qualify, assent, taskPosts, taskSelection, changeSelector: () => { runId = 'fresh-run-newer'; }, signAction: sign, cleanup, advance: (value: number) => { now = value; },
      change: () => { data = { qualified: false, evidenceRef: 'proof-two' }; },
      changeProvenance: () => { data = { qualified: true, evidenceRef: 'proof-two' }; },
      correct: () => { data = { qualified: true, evidenceRef: 'proof-three' }; }, retireAuthority: () => { authorityRetired = true; }, refuse: () => { refuse = true; }, hold: (value: Promise<void>) => { hold = value; } };
  }
  async function restoreNative(test: ReturnType<typeof nativeFixture>, calculate = false) {
    const first = await test.attach(); await test.invoke(first, 'save');
    const saved = test.host.getSnapshot().controller!.saved!;
    first.dispose(); test.host.dispose(); test.engine.dispose();
    if (calculate) {
      test.policy.definition.items.push({ key: 'qualification', type: 'field', dataType: 'boolean', label: 'Qualification' });
      test.policy.definition.binds!.push({ path: 'qualification', calculate: "@instance('facts').qualified" });
    }
    const host = createNativePackageSigningHost(test.policy);
    const engine = createFormEngine(test.policy.definition);
    engine.loadResponseData(saved.response.data as Parameters<typeof engine.loadResponseData>[0]);
    const replacements: ReturnType<typeof createFormEngine>[] = [];
    const configure = () => host.configureRuntime({ engine, definition: test.policy.definition,
      draftKey: saved.draftKey, claim: null, activeLocale: 'en', restoredResponse: saved.response,
      restoredSavedDraft: saved, exchangeEngine: async (request: RespondentEngineExchange) => {
        request.assertCurrent(); request.adopt(); replacements.push(request.engine as ReturnType<typeof createFormEngine>);
      } });
    return { host, engine, saved, configure, cleanup: () => {
      host.dispose(); engine.dispose(); replacements.forEach(replacement => replacement.dispose()); test.cleanup();
    } };
  }
  it('rechecks current unsigned language after pending recovery, explicit selection and an ordinary Save', async () => {
    const test = nativeFixture();
    const first = await test.prepared();
    const preparation = structuredClone(test.host.getSnapshot().controller!.prepared!);
    first.dispose(); test.host.dispose(); test.engine.dispose();
    const spanish: LocaleDocument = { ...test.policy.locales[0], url: 'urn:test:locale:es', locale: 'es' };
    const locales = [...test.policy.locales, spanish];
    const operationId = '019c7714-3b77-74d1-9866-e1f484aae2ab';
    const pending = { ...preparation, operationId };
    const restorePending = vi.fn(async () => ({ kind: 'prepared' as const, preparation, operationId }));
    const host = createNativePackageSigningHost({ ...test.policy, locales,
      bundle: { ...test.policy.bundle, documents: { ...test.policy.bundle.documents, [spanish.url!]: spanish } },
      controller: { ...test.policy.controller, signing: { ...test.policy.controller.signing, restorePending } } });
    const engine = createFormEngine(test.policy.definition); locales.forEach(document => engine.loadLocale(document));
    engine.setLocale('en'); engine.loadResponseData(preparation.response.data as Parameters<typeof engine.loadResponseData>[0]);
    const replacements: ReturnType<typeof createFormEngine>[] = []; let currentEngine: typeof engine = engine;
    try {
      const lease = await host.configureRuntime({ engine, definition: test.policy.definition, draftKey: preparation.draftKey,
        claim: null, activeLocale: 'en', restoredResponse: preparation.response, restoredPendingSign: pending,
        exchangeEngine: async request => { request.assertCurrent(); request.adopt(); currentEngine = request.engine as typeof engine; replacements.push(currentEngine); } });
      await lease.afterMount?.();
      expect(restorePending).toHaveBeenCalledOnce();
      expect(host.getSnapshot().controller?.phase).toBe('prepared');
      await host.selectLocale('es');
      expect(host.getSnapshot().signingLanguageRequired).toBe('save');
      await expect(test.invoke(lease, 'prepare', 'pending-language')).rejects.toThrow('native-signing-language-save-required');
      const admission = test.policy.controller.roles.saveOwned!;
      const result = await lease.responseActionInvoker({ document: admission.document, actionRef: admission.actionRef,
        invocationContext: { invocationId: 'save-recovered-language' }, ports: { dispatchHostEvent: vi.fn(), submit: () => ({
          response: currentEngine.getResponse({ profile: 'on-submit', id: preparation.response.id }), validationReport: currentEngine.getValidationReport({ profile: 'on-submit' }) }) } });
      expect(('invocation' in result ? result.invocation : result).status, JSON.stringify({ result, state: host.getSnapshot().controller })).toBe('completed');
      expect(host.getSnapshot().controller?.saved?.response.displayedLocale?.locale).toBe('es');
      expect(host.getSnapshot().signingLanguageRequired).toBeUndefined();
      await host.selectLocale('en');
      const calls = [test.qualify.mock.calls.length, test.saveDraft.mock.calls.length, test.prepare.mock.calls.length];
      await expect(test.invoke(lease, 'prepare', 'new-unsaved-language')).rejects.toThrow('native-signing-language-save-required');
      expect(host.getSnapshot().signingLanguageRequired).toBe('save');
      expect([test.qualify.mock.calls.length, test.saveDraft.mock.calls.length, test.prepare.mock.calls.length]).toEqual(calls);
      lease.dispose();
    } finally { host.dispose(); engine.dispose(); replacements.forEach(value => value.dispose()); test.cleanup(); }
  });
  it('qualifies restored native facts and explicitly checks and prepares without another Save', async () => {
    const test = nativeFixture(); const restored = await restoreNative(test);
    const lease = await restored.configure(); await lease.afterMount!();
    expect(restored.host.getSnapshot().nativeReadiness).toBe('ready');
    const count = test.qualify.mock.calls.length;
    await restored.host.qualifyCurrentVisit!();
    expect(test.qualify.mock.calls.length).toBe(count + 1);
    expect(test.qualify.mock.calls.at(-1)![0]).toEqual(restored.saved);
    await test.invoke(lease, 'prepare');
    expect(restored.host.getSnapshot().controller?.phase).toBe('prepared');
    expect(test.saveDraft).toHaveBeenCalledOnce(); lease.dispose(); restored.cleanup();
  });
  it('keeps a restored saved checkpoint Pending when its native source refuses', async () => {
    const test = nativeFixture(); const restored = await restoreNative(test); test.refuse();
    const lease = await restored.configure(); await lease.afterMount!();
    expect(restored.host.getSnapshot().nativeReadiness).toBe('pending');
    expect(restored.host.getSnapshot().controller?.saved).toEqual(restored.saved);
    await expect(test.invoke(lease, 'prepare')).rejects.toThrow('native-facts-pending-save-required');
    expect(test.prepare).not.toHaveBeenCalled();
    expect(test.saveDraft).toHaveBeenCalledOnce(); lease.dispose(); restored.cleanup();
  });
  it('requires Save when restored native facts recalculate response data', async () => {
    const test = nativeFixture(); const restored = await restoreNative(test, true);
    const lease = await restored.configure(); await lease.afterMount!();
    expect(restored.host.getSnapshot().nativeReadiness).toBe('needs-save');
    expect(restored.host.getSnapshot().controller?.saved).toEqual(restored.saved);
    await expect(test.invoke(lease, 'prepare')).rejects.toThrow('native-facts-pending-save-required');
    expect(test.prepare).not.toHaveBeenCalled();
    expect(test.saveDraft).toHaveBeenCalledOnce(); lease.dispose(); restored.cleanup();
  });

  it('reconciles a failed task Sign through candidate authority without a Screener context', async () => {
    const test = nativeFixture();
    expect(test.policy.nativeScreener).toBeUndefined();
    const generation = test.host.getSnapshot().sessionGeneration;
    const marker = test.host.allocateSurfaceSessionMarker(generation);
    const visit = test.host.createSurfaceVisit(marker, generation); visit.activate();
    const ports = visit.bindRuntime();
    await test.prepared(); await test.assent();
    test.sign.mockRejectedValueOnce(new Error('Sign result not received'));
    expect((await test.signAction()).status).toBe('failed');
    expect(test.host.getSnapshot().controller?.retrySignAvailable).toBe(true);
    const result = await ports.retrySigningResult!();
    expect(('invocation' in result ? result.invocation : result).status).toBe('completed');
    expect(test.sign).toHaveBeenCalledTimes(2);
    expect(test.host.getSnapshot().controller?.signed).toBeDefined();
    expect(test.assertOwner).toHaveBeenCalled();
    visit.dispose(); test.cleanup();
  });
  it('refuses changed task ownership before retrying a Sign effect', async () => {
    const test = nativeFixture();
    const generation = test.host.getSnapshot().sessionGeneration;
    const marker = test.host.allocateSurfaceSessionMarker(generation);
    const visit = test.host.createSurfaceVisit(marker, generation); visit.activate();
    const ports = visit.bindRuntime(); await test.prepared(); await test.assent();
    test.sign.mockRejectedValueOnce(new Error('Sign result not received'));
    expect((await test.signAction()).status).toBe('failed');
    test.assertOwner.mockImplementationOnce(() => { throw new Error('Task owner retired'); });
    await expect(ports.retrySigningResult!()).rejects.toThrow('Task owner retired');
    expect(test.sign).toHaveBeenCalledTimes(1); visit.dispose(); test.cleanup();
  });
  it('refuses a retired task retry visit before any further Sign effect', async () => {
    const test = nativeFixture();
    const generation = test.host.getSnapshot().sessionGeneration;
    const marker = test.host.allocateSurfaceSessionMarker(generation);
    const visit = test.host.createSurfaceVisit(marker, generation); visit.activate();
    const ports = visit.bindRuntime(); await test.prepared(); await test.assent();
    test.sign.mockRejectedValueOnce(new Error('Sign result not received'));
    expect((await test.signAction()).status).toBe('failed');
    visit.dispose();
    await expect(ports.retrySigningResult!()).rejects.toThrow('native-visit-retired');
    expect(test.sign).toHaveBeenCalledTimes(1); test.cleanup();
  });
  it('restores healthy Prepare availability after a refused successor Save without retiring its facts', async () => {
    const test = nativeFixture(); const lease = await test.attach(); await test.invoke(lease, 'save');
    let release!: () => void; const saved = structuredClone(test.host.getSnapshot().controller!.saved!);
    test.saveDraft.mockImplementationOnce(async () => { await new Promise<void>(resolve => { release = resolve; }); throw new Error('Save refused'); });
    const saving = test.invoke(lease, 'save-owned'); await vi.waitFor(() => expect(release).toBeDefined());
    await expect(test.invoke(lease, 'prepare')).rejects.toThrow('native-facts-pending-save-required');
    expect(test.host.getSnapshot().nativeReadiness).toBe('ready'); release(); await saving;
    expect(test.host.getSnapshot().controller!.saved).toEqual(saved);
    expect(test.replacements.at(-1)!.getInstanceData('readiness', 'prepareReady')).toBe(true);
    await test.invoke(lease, 'prepare'); expect(test.prepare).toHaveBeenCalledOnce(); lease.dispose(); test.cleanup();
  });
  it('keeps a successor Save available while removing stale Prepare availability immediately', async () => {
    const test = nativeFixture(); const lease = await test.attach(); await test.invoke(lease, 'save');
    const saved = structuredClone(test.host.getSnapshot().controller!.saved!); let release!: () => void;
    const original = test.saveDraft.getMockImplementation()!;
    test.saveDraft.mockImplementationOnce(async input => { await new Promise<void>(resolve => { release = resolve; }); return original(input); });
    const saving = test.invoke(lease, 'save-owned'); await vi.waitFor(() => expect(release).toBeDefined());
    expect(test.host.getSnapshot().controller!.saved).toEqual(saved);
    expect(test.replacements.at(-1)!.getInstanceData('readiness', 'prepareReady')).toBe(false);
    expect(test.replacements.at(-1)!.getInstanceData('readiness', 'ready')).toBe(true);
    await expect(test.invoke(lease, 'prepare')).rejects.toThrow('native-facts-pending-save-required');
    expect(test.prepare).not.toHaveBeenCalled(); release(); await saving;
    expect(test.replacements.at(-1)!.getInstanceData('readiness', 'prepareReady')).toBe(true);
    lease.dispose(); test.cleanup();
  });
  it.each(['saved', 'prepared', 'pending', 'signed'] as const)('expires the selected 117-second facts while preserving %s receipts and review', async stage => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const test = nativeFixture(false, 117_000); const lease = await test.attach();
    try {
      await test.invoke(lease, 'save');
      if (stage !== 'saved') await test.invoke(lease, 'prepare');
      if (stage === 'pending' || stage === 'signed') {
        await test.assent();
        if (stage === 'pending') test.sign.mockRejectedValueOnce(new Error('Sign reply unavailable'));
        await test.signAction();
      }
      const snapshot = structuredClone(test.host.getSnapshot().controller); const runtime = test.host.getSnapshot().runtime;
      const calls = test.qualify.mock.calls.length;
      test.advance(117_000); await vi.advanceTimersByTimeAsync(117_000);
      expect(test.host.getSnapshot().nativeReadiness).toBe('expired');
      expect(test.host.getSnapshot().controller).toEqual(snapshot);
      expect(test.host.getSnapshot().runtime).toBe(runtime); expect(test.qualify).toHaveBeenCalledTimes(calls);
      expect(test.replacements.at(-1)!.getInstanceData('readiness', 'prepareReady')).toBe(false);
      expect(test.replacements.at(-1)!.getInstanceData('readiness', 'ready')).toBe(true);
      if (stage === 'pending') expect(test.host.getSnapshot().controller!.retrySignAvailable).toBe(true);
    } finally { lease.dispose(); test.cleanup(); vi.useRealTimers(); }
  });
  it('fences an old queued expiry callback after a successor candidate replaces its facts', async () => {
    const timers = vi.spyOn(globalThis, 'setTimeout'); const test = nativeFixture(false, 117_000);
    const lease = await test.attach();
    try {
      await test.invoke(lease, 'save'); const old = timers.mock.calls.find(call => call[1] === 117_000)![0] as () => void;
      test.advance(500); await test.invoke(lease, 'save-owned'); const saved = test.host.getSnapshot().controller!.saved;
      old(); expect(test.host.getSnapshot().nativeReadiness).toBe('ready');
      expect(test.host.getSnapshot().controller!.saved).toBe(saved);
      expect(test.replacements.at(-1)!.getInstanceData('readiness', 'prepareReady')).toBe(true);
    } finally { lease.dispose(); test.cleanup(); timers.mockRestore(); }
  });
  it('compares all saved core fields after Prepare without erasing its additive content', async () => {
    const test = nativeFixture(); const lease = await test.prepared();
    try {
      const prepared = test.host.getSnapshot().controller!.prepared!;
      const { draftKey, response, draft, actor, evidence } = prepared;
      const saved = structuredClone({ draftKey, response, draft, actor, evidence });
      const candidate = { saved, response: structuredClone(response), assertCurrent() {} };
      const guard = await test.host.prePrepareCandidate!(candidate); guard.assertCurrent();
      for (const changed of [
        { ...candidate, saved: { ...saved, draftKey: { ...saved.draftKey, subjectRef: 'foreign' } } },
        { ...candidate, saved: { ...saved, draft: { ...saved.draft, version: saved.draft.version + 1 } } },
        { ...candidate, saved: { ...saved, actor: { ...saved.actor, id: 'foreign' } } },
        { ...candidate, saved: { ...saved, evidence: { ...saved.evidence, form_version_id: 'foreign' } } },
        { ...candidate, saved: { ...saved, response: { ...saved.response, data: { ...saved.response.data, injected: true } } } },
        { ...candidate, response: { ...response, displayedLocale: { locale: 'es', url: 'urn:foreign', version: '1' } } },
      ]) await expect(test.host.prePrepareCandidate!(changed)).rejects.toThrow('native-prepare-candidate-mismatch');
      const retired = new Error('test owner retired');
      await expect(test.host.prePrepareCandidate!({ ...candidate, assertCurrent() { throw retired; } })).rejects.toBe(retired);
      expect(test.host.getSnapshot().controller!.prepared).toBe(prepared); expect(prepared.content).toBeDefined();
      expect(test.prepare).toHaveBeenCalledOnce(); test.advance(90_000);
      expect(() => guard.assertCurrent()).toThrow('native-facts-pending-save-required');
    } finally { lease.dispose(); test.cleanup(); }
  });
  it('captures exact saved facts for the Prepare dispatch guard while permitting the ordinary completed status change', async () => {
    const test = nativeFixture(); const lease = await test.attach(); await test.invoke(lease, 'save');
    const saved = structuredClone(test.host.getSnapshot().controller!.saved!); const response = { ...structuredClone(saved.response), status: 'completed' as const };
    const input = { saved, response, assertCurrent() {} };
    const guard = await test.host.prePrepareCandidate!(input); guard.assertCurrent();
    for (const changed of [
      { ...input, saved: { ...saved, draft: { ...saved.draft, version: saved.draft.version + 1 } } },
      { ...input, response: { ...response, data: { ...response.data, injected: true } } },
      { ...input, response: { ...response, displayedLocale: { locale: 'es', url: 'urn:changed', version: 'changed' } } },
    ]) await expect(test.host.prePrepareCandidate!(changed)).rejects.toThrow('native-prepare-candidate-mismatch');
    test.advance(90_000); expect(() => guard.assertCurrent()).toThrow('native-facts-pending-save-required');
    expect(test.host.getSnapshot().controller!.saved).toEqual(saved); expect(test.prepare).not.toHaveBeenCalled();
    lease.dispose(); test.cleanup();
  });
  it.each([undefined, NaN, -1])('treats a malformed reported lifetime %s as unavailable without inventing nonexpiry', async value => {
    const test = nativeFixture(); const original = test.qualify.getMockImplementation()!;
    test.qualify.mockImplementationOnce(async (saved, lifetime) => ({ ...await original(saved, lifetime), remainingMilliseconds: () => value as number }));
    const lease = await test.attach(); await test.invoke(lease, 'save');
    expect(test.host.getSnapshot().nativeReadiness).toBe('pending');
    expect(test.replacements.at(-1)!.getInstanceData('readiness', 'prepareReady')).toBe(false);
    await expect(test.invoke(lease, 'prepare')).rejects.toThrow('native-facts-pending-save-required'); expect(test.prepare).not.toHaveBeenCalled();
    lease.dispose(); test.cleanup();
  });
  it('keeps unknown lifetime conservative for authored availability while preserving supported imperative currentness', async () => {
    const test = nativeFixture(false, 90_000, false); const lease = await test.attach();
    try {
      await test.invoke(lease, 'save'); expect(test.host.getSnapshot().nativeReadiness).toBe('ready');
      expect(test.replacements.at(-1)!.getInstanceData('readiness', 'prepareReady')).toBe(false);
      await test.invoke(lease, 'prepare'); expect(test.prepare).toHaveBeenCalledOnce();
    } finally { lease.dispose(); test.cleanup(); }
  });
  it('accepts explicit nonexpiring lifetime without scheduling an expiry', async () => {
    const test = nativeFixture(false, Infinity); const lease = await test.attach();
    try {
      await test.invoke(lease, 'save'); test.advance(1_000_000);
      expect(test.replacements.at(-1)!.getInstanceData('readiness', 'prepareReady')).toBe(true);
      await test.invoke(lease, 'prepare'); expect(test.prepare).toHaveBeenCalledOnce();
    } finally { lease.dispose(); test.cleanup(); }
  });
  it('keeps Prepare unavailable while a committed Save waits for qualification', async () => {
    const test = nativeFixture(); const lease = await test.attach(); let release!: () => void;
    test.hold(new Promise<void>(resolve => { release = resolve; }));
    const saving = test.invoke(lease, 'save'); await vi.waitFor(() => expect(test.qualify).toHaveBeenCalledOnce());
    expect(test.host.getSnapshot().controller!.saved).toBeDefined();
    expect(test.engine.getInstanceData('readiness', 'ready')).toBe(true);
    expect(test.engine.getInstanceData('readiness', 'prepareReady')).toBe(false);
    await expect(test.invoke(lease, 'prepare')).rejects.toThrow('native-facts-pending-save-required');
    expect(test.prepare).not.toHaveBeenCalled(); release(); await saving;
    expect(test.replacements.at(-1)!.getInstanceData('readiness', 'prepareReady')).toBe(true);
    lease.dispose(); test.cleanup();
  });
  it('refuses expired facts before Prepare writes and preserves the exact saved checkpoint', async () => {
    const test = nativeFixture(); const lease = await test.attach(); await test.invoke(lease, 'save');
    const saved = structuredClone(test.host.getSnapshot().controller!.saved!); test.advance(90_000);
    await expect(test.invoke(lease, 'prepare')).rejects.toThrow('native-facts-pending-save-required');
    expect(test.prepare).not.toHaveBeenCalled(); expect(test.host.getSnapshot().controller!.saved).toEqual(saved);
    expect(test.replacements.at(-1)!.getInstanceData('readiness', 'ready')).toBe(true);
    expect(test.replacements.at(-1)!.getInstanceData('readiness', 'prepareReady')).toBe(false);
    lease.dispose(); test.cleanup();
  });
  it.each(['unchanged', 'changed findings', 'retired authority'] as const)('composes actual task hydration and separate signed Submit after expiry with %s', async mode => {
    vi.useFakeTimers();
    const test = nativeFixture(false, 90_000, true, true, true);
    try {
      await test.prepared(); await test.assent();
      expect((await test.signAction()).status).toBe('completed'); await test.assent();
      const signed = structuredClone(test.host.getSnapshot().controller!.signed!);
      const qualificationCount = test.qualify.mock.calls.length;
      test.advance(120_000); vi.advanceTimersByTime(90_000);
      expect(test.host.getSnapshot().nativeReadiness).toBe('expired');
      if (mode === 'changed findings') test.change();
      if (mode === 'retired authority') test.retireAuthority();
      const admission = test.policy.controller.roles.submit!;
      const result = await test.host.widgetExecutor({ document: admission.document, actionRef: admission.actionRef,
        invocationId: 'neutral-expired-task-submit', source: admission.widgetSource!,
        responseContext: { inputName: 'response', source: { catalogRef: 'urn:test:catalog', sourceRef: 'host:response' },
          definition: test.policy.definition, response: signed.response },
        input: { draftId: signed.draft.id, draftVersion: signed.draft.version, canonical_response: signed.response as never } });
      const invocation = 'invocation' in result ? result.invocation : result;
      expect(test.host.getSnapshot().controller!.signed).toEqual(signed); expect(test.sign).toHaveBeenCalledOnce();
      if (mode === 'unchanged') {
        expect(invocation.status).toBe('completed'); expect(test.taskPosts).toHaveBeenCalledOnce();
        expect(test.qualify.mock.calls.length).toBe(qualificationCount + 1);
        const [url, init] = test.taskPosts.mock.calls[0];
        expect(url).toBe(`https://neutral-wos.test/api/v1/tasks/${encodeURIComponent(test.taskSelection.taskId)}/response`);
        const submitted = JSON.parse(init!.body as string);
        expect(submitted).toEqual({ definitionUrl: signed.response.definitionUrl,
          definitionVersion: signed.response.definitionVersion, response: signed.response, signedDraft: signed.evidence.taskDraft!.signedDraft });
        expect(canonicalResponseSignedPayloadBytes(submitted.response)).toEqual(canonicalResponseSignedPayloadBytes(signed.response));
        expect(signed.evidence.taskDraft!.signedDraft!.expectedSignedDraftVersion).toBe(signed.draft.version);
      } else {
        expect(invocation.status).toBe('failed'); expect(test.taskPosts).not.toHaveBeenCalled();
        if (mode === 'changed findings') expect(await test.load('review')).toMatchObject({ value: { state: { status: 'pending' } } });
      }
    } finally { test.cleanup(); vi.useRealTimers(); }
  });
  it('renews actual task adapter facts after long reading with exact response and assent', async () => {
    vi.useFakeTimers();
    const test = nativeFixture(false, 90_000, true, true);
    try {
      await test.prepared(); await test.assent();
      const prepared = structuredClone(test.host.getSnapshot().controller!.prepared!); const calls = test.qualify.mock.calls.length;
      test.advance(120_000); vi.advanceTimersByTime(90_000);
      expect(test.host.getSnapshot().nativeReadiness).toBe('expired');
      const result = await test.signAction();
      expect(result).toMatchObject({ status: 'completed' });
      expect(test.sign).toHaveBeenCalledOnce(); expect(test.qualify.mock.calls.length).toBe(calls + 2);
      expect(test.sign.mock.calls[0][0].preparation).toEqual(prepared);
      expect(test.sign.mock.calls[0][0].assent).toEqual({ signerName: 'Actual signer', consentAccepted: true });
    } finally { test.cleanup(); vi.useRealTimers(); }
  });
  it.each(['changed findings', 'Source refusal', 'retired authority'] as const)('refuses actual task adapter renewal with %s before Sign', async mode => {
    const test = nativeFixture(false, 90_000, true, true);
    try {
      await test.prepared(); await test.assent();
      const prepared = structuredClone(test.host.getSnapshot().controller!.prepared!);
      test.advance(120_000);
      if (mode === 'changed findings') test.change();
      else if (mode === 'Source refusal') test.refuse();
      else test.retireAuthority();
      expect((await test.signAction()).status).toBe('failed');
      expect(test.sign).not.toHaveBeenCalled();
      expect(test.host.getSnapshot().controller!.prepared).toEqual(prepared);
      if (mode === 'changed findings') {
        expect(await test.load('review')).toMatchObject({ value: { state: { status: 'pending' } } });
        await test.assent(); const calls = test.qualify.mock.calls.length;
        expect((await test.signAction('changed-findings-assent')).status).toBe('blocked');
        expect(test.qualify.mock.calls.length).toBe(calls); expect(test.sign).not.toHaveBeenCalled();
      }
    } finally { test.cleanup(); }
  });
  it('renews expired exact photo facts after two minutes of reading, preserving completed review', async () => {
    const test = nativeFixture(); await test.prepared(); await test.assent(); const before = test.qualify.mock.calls.length;
    test.advance(120_000);
    const result = await test.signAction();
    expect(result).toMatchObject({ status: 'completed' }); expect(test.sign).toHaveBeenCalledOnce();
    expect(test.qualify.mock.calls.length).toBe(before + 2); // explicit renewal plus committed signed qualification
    expect(test.sign.mock.calls[0][0].preparation.response.data).toEqual(test.response.data);
    test.cleanup();
  });
  it('requires renewed review for changed native validation findings and never signs a failing photo', async () => {
    const test = nativeFixture(); await test.prepared(); await test.assent(); test.advance(120_000); test.change();
    expect((await test.signAction()).status).toBe('failed'); expect(test.sign).not.toHaveBeenCalled();
    expect(await test.load('review')).toMatchObject({ value: { state: { status: 'pending' } } });
    await test.assent(); const calls = test.qualify.mock.calls.length;
    expect((await test.signAction('new-assent')).status).toBe('blocked');
    expect(test.qualify.mock.calls.length).toBe(calls); expect(test.sign).not.toHaveBeenCalled();
    test.cleanup();
  });
  it('renews proof provenance while preserving exact canonical photo review and validation meaning', async () => {
    const test = nativeFixture(); await test.prepared(); await test.assent(); const oldReview = await test.reviewData();
    test.advance(120_000); test.changeProvenance();
    expect((await test.signAction()).status).toBe('completed'); expect(test.sign).toHaveBeenCalledOnce();
    expect(test.sign.mock.calls[0][0].preparation.response).toEqual(oldReview.response);
    test.cleanup();
  });
  it('refuses Source renewal failure before any Sign mutation', async () => {
    const test = nativeFixture(); await test.prepared(); await test.assent(); test.advance(120_000); test.refuse();
    expect((await test.signAction()).status).toBe('failed'); expect(test.sign).not.toHaveBeenCalled();
    expect(test.host.getSnapshot().nativeReadiness).toBe('pending'); expect(test.host.getSnapshot().runtime).toBeUndefined();
    expect(test.host.getSnapshot().controller!.prepared!.response.data).toEqual(test.response.data);
    test.cleanup();
  });
  it('records only host admission metadata and preserves refusal when the observer throws', async () => {
    const test = nativeFixture(); const admission = test.policy.controller.roles.submit!;
    test.host.dispose();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => { throw new Error('private observer'); });
    try {
      expect(() => test.host.widgetExecutor({ document: admission.document, actionRef: admission.actionRef,
        invocationId: 'private-task-invocation', source: admission.widgetSource!, input: {} })).toThrow('native-runtime-unavailable');
      expect(warn.mock.calls).toEqual([['Native form Submit diagnostic', '{"stage":"host-admission","kind":"failed"}']]);
    } finally { warn.mockRestore(); test.cleanup(); }
  });
  it('preserves an already committed signature when expired signed Submit renewal is refused', async () => {
    const test = nativeFixture(); await test.prepared(); await test.assent(); expect((await test.signAction()).status).toBe('completed');
    await test.assent(); const signed = structuredClone(test.host.getSnapshot().controller!.signed!);
    test.advance(120_000); test.refuse(); const admission = test.policy.controller.roles.submit!;
    const result = await test.host.widgetExecutor({ document: admission.document, actionRef: admission.actionRef, invocationId: 'submit-after-reading',
      source: admission.widgetSource!, responseContext: { inputName: 'response', source: { catalogRef: 'urn:test:catalog', sourceRef: 'host:response' },
        definition: test.policy.definition, response: signed.response }, input: { draftId: signed.draft.id, draftVersion: signed.draft.version, canonical_response: signed.response as never } });
    expect('invocation' in result ? result.invocation.status : result.status).toBe('failed');
    expect(test.host.getSnapshot().controller!.signed).toEqual(signed);
    expect(test.policy.controller.submitTransport!.submit).not.toHaveBeenCalled(); expect(test.sign).toHaveBeenCalledOnce();
    test.cleanup();
  });
  it('captures one exact external current-check selector for signed Submit and retains it across same-attempt retry', async () => {
    const test = nativeFixture(true); await test.prepared(); await test.assent();
    expect((await test.signAction()).status).toBe('completed'); await test.assent();
    const signed = structuredClone(test.host.getSnapshot().controller!.signed!);
    const signedBytes = JSON.stringify(signed.response); const beforeSignCalls = test.sign.mock.calls.length;
    const transport = test.policy.controller.submitTransport!.submit as ReturnType<typeof vi.fn>;
    transport.mockRejectedValueOnce(new Error('temporary Submit refusal'));
    transport.mockResolvedValue({ referenceNumber: signed.response.id, status: 'accepted', recordKind: 'response' });
    const submit = () => {
      const admission = test.policy.controller.roles.submit!;
      return test.host.widgetExecutor({ document: admission.document, actionRef: admission.actionRef, invocationId: 'same-submit-attempt',
        source: admission.widgetSource!, responseContext: { inputName: 'response', source: { catalogRef: 'urn:test:catalog', sourceRef: 'host:response' },
          definition: test.policy.definition, response: signed.response }, input: { draftId: signed.draft.id, draftVersion: signed.draft.version, canonical_response: signed.response as never } });
    };
    const first = await submit(); expect('invocation' in first ? first.invocation.status : first.status).toBe('failed');
    expect(transport.mock.calls[0][3]).toEqual({ nativeCurrentCheck: { selectionHash: `sha256:${'a'.repeat(64)}`, runId: 'fresh-run-original', runRevision: 1 } });
    test.changeSelector(); test.advance(120_000);
    const second = await submit(); expect('invocation' in second ? second.invocation.status : second.status).toBe('completed');
    expect(transport.mock.calls[1][3]).toEqual(transport.mock.calls[0][3]);
    expect(JSON.stringify(test.host.getSnapshot().controller!.signed!.response)).toBe(signedBytes);
    expect(test.sign.mock.calls.length).toBe(beforeSignCalls); test.cleanup();
  });
  it('joins concurrent explicit actions and refuses a retired owner during renewal', async () => {
    const test = nativeFixture(); await test.prepared(); await test.assent(); test.advance(120_000);
    let release!: () => void; test.hold(new Promise<void>(resolve => { release = resolve; }));
    const calls = test.qualify.mock.calls.length; const a = test.signAction('one'); const b = test.signAction('two');
    await vi.waitFor(() => expect(test.qualify.mock.calls.length).toBe(calls + 1));
    test.host.dispose(); release();
    expect((await a).status).toBe('failed'); expect((await b).status).toBe('failed'); expect(test.sign).not.toHaveBeenCalled();
    test.cleanup();
  });
});

// Restored screening uses the real coordinator. This fake owns only immutable association storage and qualified hydration ports.
describe('restored unsigned Screener checkpoints', () => {
  async function restoredFixture(renew = false) {
    const issued = await hydrationFixture();
    const associationStore = new Map<string, ScreenerAssociation>();
    let holdHydration: Promise<void> | undefined;
    let authorityCurrent = true;
    const authority = new AbortController();
    let currentRun = issued.input.run;
    const retain = vi.fn<ScreenerRetention['retain']>(async () => currentRun);
    const associate = vi.fn<ScreenerRetention['associate']>(async request => {
      request.assertCurrent();
      const run = request.run.run;
      if (request.saved.actor.id !== run.owner.subjectRef) throw new Error('Owner differs');
      const value: ScreenerAssociation = { scope: run.scope, owner: run.owner, draftId: request.saved.draft.id,
        draftVersion: request.saved.draft.version, candidateHash: await computeJcsSha256Digest(request.saved.response),
        selectionHash: run.selectionHash, runId: run.runId, runRevision: run.revision,
        evidenceHash: run.evidenceHash, associatedAt: issued.input.association.associatedAt };
      const key = JSON.stringify([value.scope, value.draftId, value.draftVersion]);
      const existing = associationStore.get(key);
      if (existing && JSON.stringify({ ...existing, associatedAt: '' }) !== JSON.stringify({ ...value, associatedAt: '' })) {
        throw new Error('Immutable association conflict');
      }
      if (!existing) associationStore.set(key, structuredClone(value));
      return structuredClone(existing ?? value);
    });
    const hydrate = vi.fn<ScreenerHydration['hydrate']>(async request => {
      await holdHydration; request.assertCurrent();
      const view = { ...issued.view, draftId: request.saved.draft.id, draftVersion: request.saved.draft.version,
        candidateHash: await computeJcsSha256Digest(request.saved.response), owner: request.run.run.owner,
        results: issued.view.results.map(result => ({ ...result, data: { eligible: true, evidenceRef: request.run.run.evidenceRef } })) };
      return { view, ...(request.nativeCurrentCheck ? { nativeCurrentCheck: request.nativeCurrentCheck } : {}),
        assertCurrent: request.assertCurrent, assertReady: () => { request.assertCurrent(); if (renew && now - Number(request.run.run.evaluatedAt) > 300_000) throw new Error('evidence-expired'); } };
    });
    let now = 0;
    const renewRun = vi.fn<NonNullable<ScreenerRetention['refresh']>>(async request => {
      request.assertCurrent();
      currentRun = { ...request.run, acceptance: { checkedAt: String(now), qualification: request.run.run.qualification },
        run: { ...request.run.run, revision: request.run.run.revision + 1, evaluatedAt: String(now), evidenceRef: `fresh:${now}` } };
      return currentRun;
    });
    const recover = vi.fn<NonNullable<ScreenerRetention['recover']>>(async request => {
      request.assertCurrent(); return { ...currentRun, acceptance: null };
    });
    const refresh = vi.fn<NonNullable<NativePackageSigningHostPolicy['hostEvents']>[number]['handle']>(async context => { await context.refreshSavedFacts(); });
    const test = fixture(true, undefined, policy => {
      const initial = policy.controller.roles.saveInitial!;
      initial.document.actions.push({ id: 'refresh-checks', intent: 'review', validation: { profile: 'off', blocking: 'non-blocking', persistence: 'none' },
        effects: [{ type: 'hostEvent', eventName: 'refresh-checks' }] });
      policy.hostEvents = [{ artifactRef: 'urn:test:actions', actionRef: 'refresh-checks', eventName: 'refresh-checks', handle: refresh }];
      const ownedAction = structuredClone(initial.document.actions.find(action => action.id === initial.actionRef)!);
      ownedAction.id = 'save-owned';
      ownedAction.effects = [{ type: 'serviceRequest', requestRef: 'save-owned', idempotencyKey: '@invocation.id' }];
      initial.document.actions.push(ownedAction);
      const ownedRequest = structuredClone(initial.document['x-formspec-runtime']!.requests.find(request => request.id === initial.requestRef)!);
      ownedRequest.id = 'save-owned'; ownedRequest.request.method = 'PATCH'; ownedRequest.request.pathTemplate = '/drafts/{draftId}';
      ownedRequest.request.pathBindings = { draftId: { from: 'input', path: 'draftId' } };
      initial.document['x-formspec-runtime']!.requests.push(ownedRequest);
      policy.controller.roles.saveOwned = { ...initial, actionRef: 'save-owned', requestRef: 'save-owned' };
      currentRun = { ...currentRun, selection: { ...currentRun.selection, evaluationSelection: {
        ...currentRun.selection.evaluationSelection, definitionUrl: policy.definition.url,
        definitionVersion: policy.definition.version, formId: policy.publication.formId, formVersionId: policy.publication.formVersionId } },
        run: { ...currentRun.run, owner: { ...currentRun.run.owner, subjectRef: 'server-actor',
          authenticated: { ...currentRun.run.owner.authenticated, subjectRef: 'server-actor' } } } };
      policy.nativeScreener = { selectionKey: 'checkpoint-selection', elapsedNow: () => 0, retention: { retain, associate, ...(renew ? { refresh: renewRun, recover } : {}) }, hydration: { hydrate },
        context: () => ({ identity: issued.input.identity, signal: authority.signal, assertCurrent() { if (!authorityCurrent) throw new Error('Authority retired'); } }) };
    });
    const complete = async (host: ReturnType<typeof createNativePackageSigningHost>) => {
      const request: SurfaceScreenerCompletionRequest = { completionId: currentRun.run.runId, selectionKey: 'checkpoint-selection',
        document: { $formspecScreener: '1.0', url: 'urn:test:screener', version: '1', title: 'Screen', items: [], evaluation: [] },
        screenerRef: { url: 'urn:test:screener', version: '1' }, answers: { flag: false }, target: 'urn:test:target',
        determination: { $formspecDetermination: '1.0', screener: { url: 'urn:test:screener', version: '1' }, timestamp: 'untrusted',
          evaluationVersion: '1', status: 'completed', overrides: { matched: [], halted: false }, phases: [], inputs: {} },
        evaluationTime: 'untrusted', allowedTargets: ['urn:test:target'], route: { surfaceId: 'surface', routeId: 'route', routeClass: undefined, params: {} },
        slotId: 'screener', visitId: 'visit', runtimeGeneration: 'render', signal: new AbortController().signal };
      expect(await host.screenerCompletion!.complete(request)).toEqual({ status: 'accepted' });
    };
    if (renew) currentRun = { ...currentRun, run: { ...currentRun.run, evaluatedAt: '0' } };
    await complete(test.host);
    const first = await test.attach(); await test.invoke(first, 'save');
    expect(test.host.getSnapshot().nativeReadiness).toBe('ready');
    const saved = structuredClone(test.host.getSnapshot().controller!.saved!);
    const originalAssociation = structuredClone([...associationStore.values()][0]);
    first.dispose(); test.host.dispose(); test.engine.dispose();
    currentRun = { ...currentRun, run: { ...currentRun.run, runId: 'fresh-run', evidenceRef: 'urn:test:fresh-evidence', evidenceHash: 'sha256:' + 'f'.repeat(64) } };
    const host = createNativePackageSigningHost(test.policy);
    const engine = createFormEngine(test.policy.definition); test.policy.locales.forEach(document => engine.loadLocale(document)); engine.setLocale('en'); engine.loadResponseData(saved.response.data as Parameters<typeof engine.loadResponseData>[0]);
    const replacements: ReturnType<typeof createFormEngine>[] = [];
    const application = { caseLedgerId: 'urn:test:case', caseReference: 'case-reference', draftRef: `urn:formspec:draft:${saved.draft.id}`, status: 'in-progress' as const };
    if (!renew) await complete(host); associate.mockClear(); hydrate.mockClear();
    const configure = () => host.configureRuntime({ engine, definition: test.policy.definition, draftKey: saved.draftKey,
      claim: null, activeLocale: 'en', restoredResponse: saved.response, restoredSavedDraft: saved, restoredApplication: application,
      exchangeEngine: async (request: RespondentEngineExchange) => { request.assertCurrent(); request.adopt(); replacements.push(request.engine as ReturnType<typeof createFormEngine>); } });
    return { ...test, host, engine, saved, application, originalAssociation, associationStore, associate, hydrate, configure, renewRun, recover, advance: (value: number) => { now = value; },
      holdHydration: (hold: Promise<void>) => { holdHydration = hold; }, retireAuthority: () => { authorityCurrent = false; },
      cleanup() { host.dispose(); engine.dispose(); replacements.forEach(value => value.dispose()); test.replacements.forEach(value => value.dispose()); } };
  }
  it.each(['actor', 'publication', 'hash', 'data'] as const)('refuses a crossed %s checkpoint before restoration mount', async changed => {
    const test = await restoredFixture(true);
    try {
      const saved = structuredClone(test.saved);
      if (changed === 'actor') Object.assign(saved.actor, { id: 'foreign-owner' });
      if (changed === 'publication') Object.assign(saved.evidence, { form_version_id: 'foreign-publication' });
      if (changed === 'hash') Object.assign(saved.draft, { responseHash: '0'.repeat(64) });
      if (changed === 'data') saved.response.data.fullName = 'crossed';
      await expect(test.host.restoreOwnedDraftAccess(saved, () => {})).rejects.toThrow();
      expect(test.host.getSnapshot().controller).toBeUndefined();
      expect(test.host.getSnapshot().runtime).toBeUndefined();
    } finally { test.cleanup(); }
  });
  it('refuses owner retirement while qualifying an exact restored checkpoint', async () => {
    const test = await restoredFixture(true);
    try {
      let current = true;
      const pending = test.host.restoreOwnedDraftAccess(test.saved, () => { if (!current) throw new Error('retired'); });
      current = false;
      await expect(pending).rejects.toThrow('retired');
      expect(test.host.getSnapshot().controller).toBeUndefined();
    } finally { test.cleanup(); }
  });
  it('refuses an inline saved language before screening renewal or successor Save, including an unsaved explicit choice', async () => {
    const test = await restoredFixture(true);
    try {
      const response = structuredClone(test.saved.response); delete response.displayedLocale;
      const saved: SavedResponseDraft = { ...test.saved, response, draft: { ...test.saved.draft, responseHash: await hashResponse(response) },
        evidence: { ...test.saved.evidence, canonical_response: response } };
      test.engine.setLocale('');
      const lease = await test.host.configureRuntime({ engine: test.engine, definition: test.policy.definition,
        draftKey: saved.draftKey, claim: null, activeLocale: '', restoredResponse: saved.response,
        restoredSavedDraft: saved, restoredApplication: test.application });
      test.advance(301_000);
      const calls = () => [test.recover.mock.calls.length, test.renewRun.mock.calls.length, test.hydrate.mock.calls.length, test.saveDraft.mock.calls.length];
      const before = calls();
      await expect(test.invoke(lease, 'prepare')).rejects.toThrow('native-signing-language-save-required');
      expect(calls()).toEqual(before);
      await test.host.selectLocale('en');
      await expect(test.invoke(lease, 'prepare', 'unsaved-language')).rejects.toThrow('native-signing-language-save-required');
      expect(calls()).toEqual(before);
      expect(test.host.getSnapshot().application).toEqual(test.application);
      expect(test.prepare).not.toHaveBeenCalled(); expect(test.sign).not.toHaveBeenCalled();
      lease.dispose();
    } finally { test.cleanup(); }
  });
  it('refreshes a saved photo after the 300-second evidence limit and prepares the exact successor', async () => {
    const test = await restoredFixture(true);
    try {
      const lease = await test.configure(); test.advance(301_000);
      const response = structuredClone(test.saved.response);
      await test.invoke(lease, 'prepare');
      expect(test.recover).toHaveBeenCalledOnce(); expect(test.renewRun).toHaveBeenCalledOnce();
      expect(test.saveDraft).toHaveBeenCalledTimes(2);
      expect(test.saveDraft.mock.calls.at(-1)![0].response).toEqual(response);
      const successor = test.associate.mock.calls[0][0].saved;
      expect(successor.draft.version).toBe(test.saved.draft.version + 1);
      expect(successor.response).toEqual(response); expect(test.host.getSnapshot().application).toEqual(test.application);
      expect(test.prepare).toHaveBeenCalledOnce(); expect(test.sign).not.toHaveBeenCalled();
      expect([...test.associationStore.values()]).toContainEqual(test.originalAssociation);
      lease.dispose();
    } finally { test.cleanup(); }
  });
  it('uses the installed hydrated engine for Prepare after replacing the renderer', async () => {
    const test = await restoredFixture(true);
    try {
      const lease = await test.configure(); test.advance(301_000);
      const admission = test.policy.controller.roles.prepare!;
      const staleSubmit = vi.fn(() => { throw new Error('old renderer submit'); });
      const result = await lease.responseActionInvoker({ document: admission.document, actionRef: admission.actionRef,
        invocationContext: { invocationId: 'fresh-engine-prepare' }, ports: { dispatchHostEvent: vi.fn(), submit: staleSubmit } });
      expect(('invocation' in result ? result.invocation : result).status).toBe('completed');
      expect(staleSubmit).not.toHaveBeenCalled(); expect(test.prepare).toHaveBeenCalledOnce(); expect(test.sign).not.toHaveBeenCalled();
      lease.dispose();
    } finally { test.cleanup(); }
  });
  it('refuses unsaved renderer edits before screening refresh or successor Save', async () => {
    const test = await restoredFixture(true);
    try {
      const lease = await test.configure(); test.advance(301_000); test.engine.setValue('fullName', null);
      await expect(test.invoke(lease, 'prepare')).rejects.toThrow('native-saved-facts-refresh-unavailable');
      expect(test.recover).not.toHaveBeenCalled(); expect(test.renewRun).not.toHaveBeenCalled();
      expect(test.saveDraft).toHaveBeenCalledTimes(1); expect(test.prepare).not.toHaveBeenCalled(); lease.dispose();
    } finally { test.cleanup(); }
  });
  it('uses a fresh act on later refused-Save retry and preserves a committed successor after hydration failure', async () => {
    const test = await restoredFixture(true);
    try {
      const lease = await test.configure(); test.advance(301_000);
      test.saveDraft.mockRejectedValueOnce(new Error('Save refused'));
      await expect(test.invoke(lease, 'refresh-checks')).rejects.toThrow('native-host-event-handler-failed');
      expect(test.host.getSnapshot().controller!.saved).toEqual(test.saved);
      expect(test.renewRun).toHaveBeenCalledOnce();
      test.advance(602_000);
      test.hydrate.mockRejectedValueOnce(new Error('Source unavailable'));
      await expect(test.invoke(lease, 'refresh-checks')).rejects.toThrow('native-host-event-handler-failed');
      const committed = structuredClone(test.host.getSnapshot().controller!.saved!);
      expect(committed.draft.version).toBe(test.saved.draft.version + 1);
      expect(test.renewRun).toHaveBeenCalledTimes(2); const saves = test.saveDraft.mock.calls.length;
      await test.invoke(lease, 'refresh-checks');
      expect(test.saveDraft).toHaveBeenCalledTimes(saves); expect(test.renewRun).toHaveBeenCalledTimes(2);
      expect(test.host.getSnapshot().controller!.saved).toEqual(committed); expect(test.sign).not.toHaveBeenCalled(); lease.dispose();
    } finally { test.cleanup(); }
  });
  it('coalesces explicit checks and refuses a retired owner before successor Save', async () => {
    const test = await restoredFixture(true);
    try {
      const lease = await test.configure(); test.advance(301_000); let release!: () => void;
      const hold = new Promise<void>(resolve => { release = resolve; });
      const original = test.renewRun.getMockImplementation()!;
      test.renewRun.mockImplementationOnce(async request => { await hold; return original(request); });
      const first = test.invoke(lease, 'refresh-checks', 'check-one');
      const second = test.invoke(lease, 'refresh-checks', 'check-two');
      await vi.waitFor(() => expect(test.renewRun).toHaveBeenCalledOnce());
      test.retireAuthority(); release();
      await expect(first).rejects.toThrow('native-host-event-handler-failed');
      await expect(second).rejects.toThrow('native-host-event-handler-failed');
      expect(test.saveDraft).toHaveBeenCalledTimes(1); expect(test.host.getSnapshot().controller!.saved).toEqual(test.saved);
      lease.dispose();
    } finally { test.cleanup(); }
  });
  it.each(['owner', 'lease', 'edit'])('fences late %s retirement at successor Save dispatch', async retired => {
    const test = await restoredFixture(true);
    try {
      const lease = await test.configure(); test.advance(301_000); let release!: () => void;
      const hold = new Promise<void>(resolve => { release = resolve; });
      const original = test.saveDraft.getMockImplementation()!;
      let dispatched = false;
      test.saveDraft.mockImplementationOnce(async (request, execution) => {
        await hold; execution!.assertBeforeDispatch!(); dispatched = true; return original(request, execution);
      });
      const pending = test.invoke(lease, 'refresh-checks', 'retired-save');
      await vi.waitFor(() => expect(test.saveDraft).toHaveBeenCalledTimes(2));
      if (retired === 'owner') test.retireAuthority();
      if (retired === 'lease') lease.dispose();
      if (retired === 'edit') test.engine.setValue('fullName', null);
      release(); await expect(pending).rejects.toThrow('native-host-event-handler-failed');
      expect(dispatched).toBe(false); expect(test.prepare).not.toHaveBeenCalled(); expect(test.sign).not.toHaveBeenCalled();
      lease.dispose();
    } finally { test.cleanup(); }
  });
  it('late unsigned review expiry requires explicit fresh Prepare and never saves through Sign', async () => {
    const test = await restoredFixture(true);
    try {
      const lease = await test.configure(); test.advance(301_000); await test.invoke(lease, 'prepare');
      const prepared = structuredClone(test.host.getSnapshot().controller!.prepared!);
      test.advance(602_000);
      await expect(test.invoke(lease, 'refresh-checks')).rejects.toThrow('native-host-event-handler-failed');
      expect(test.renewRun).toHaveBeenCalledOnce();
      await expect(test.host.preSignCandidate!({ saved: prepared, operationId: 'late-sign', assertCurrent() {} })).rejects.toThrow();
      expect(test.renewRun).toHaveBeenCalledOnce(); expect(test.sign).not.toHaveBeenCalled();
      await test.invoke(lease, 'prepare', 'fresh-prepare');
      expect(test.renewRun).toHaveBeenCalledTimes(2); expect(test.prepare).toHaveBeenCalledTimes(2);
      expect(test.host.getSnapshot().controller!.prepared!.draft.version).toBeGreaterThan(prepared.draft.version);
      expect(test.sign).not.toHaveBeenCalled(); lease.dispose();
    } finally { test.cleanup(); }
  });
  it('keeps the exact restored version historical across all entry paths, then qualifies its normal Save successor', async () => {
    const test = await restoredFixture();
    try {
      const lease = await test.configure(); await lease.afterMount!(); await test.host.qualifyCurrentVisit!();
      expect(test.associate).not.toHaveBeenCalled(); expect(test.hydrate).not.toHaveBeenCalled();
      expect(test.host.getSnapshot().nativeReadiness).toBe('needs-save');
      expect(test.host.getSnapshot().controller).toMatchObject({ saved: test.saved, owned: true });
      expect(test.host.getSnapshot().application).toEqual(test.application);
      expect(test.engine.getInstanceData('readiness', 'ready')).toBe(true);
      expect(test.engine.getInstanceData('readiness', 'owned')).toBe(true);
      await expect(test.invoke(lease, 'prepare')).rejects.toThrow('native-facts-pending-save-required');
      await expect(test.invoke(lease, 'refresh-checks')).rejects.toThrow('native-host-event-handler-failed');
      await expect(test.host.preSignCandidate!({ saved: test.saved, operationId: 'explicit-pre-sign', assertCurrent() {} })).rejects.toThrow('native-restored-screener-save-required');
      expect(test.associate).not.toHaveBeenCalled(); expect(test.prepare).not.toHaveBeenCalled();
      expect(test.host.getSnapshot().nativeReadiness).toBe('needs-save');
      await test.invoke(lease, 'save-owned');
      const successor = test.host.getSnapshot().controller!.saved!;
      expect(successor.draft.id).toBe(test.saved.draft.id); expect(successor.draft.version).toBe(test.saved.draft.version + 1);
      expect(successor.response.id).toBe(test.saved.response.id); expect(successor.response.data).toEqual(test.saved.response.data);
      expect(successor.response).toEqual(test.saveDraft.mock.calls.at(-1)![0].response); expect(successor.actor).toEqual(test.saved.actor);
      expect(test.host.getSnapshot().application).toEqual(test.application); expect(test.host.getSnapshot().nativeReadiness).toBe('ready');
      expect(test.associate).toHaveBeenCalledOnce(); expect(test.associate.mock.calls[0][0].saved.draft.version).toBe(successor.draft.version);
      expect([...test.associationStore.values()]).toContainEqual(test.originalAssociation);
      expect([...test.associationStore.values()].find(value => value.draftVersion === successor.draft.version)?.runId).toBe('fresh-run');
      await test.invoke(lease, 'prepare'); expect(test.prepare).toHaveBeenCalledOnce(); lease.dispose();
    } finally { test.cleanup(); }
  });
  it('preserves the historical checkpoint and no-I/O guard after a failed Save and a returning visit', async () => {
    const test = await restoredFixture();
    try {
      const lease = await test.configure(); test.saveDraft.mockRejectedValueOnce(new Error('Save unavailable'));
      await test.invoke(lease, 'save-owned');
      expect(test.host.getSnapshot().controller!.saved).toEqual(test.saved);
      expect(test.host.getSnapshot().nativeReadiness).toBe('needs-save');
      await lease.afterMount!(); await test.host.qualifyCurrentVisit!();
      lease.dispose(); const returning = await test.configure(); await returning.afterMount!();
      expect(test.associate).not.toHaveBeenCalled(); expect(test.hydrate).not.toHaveBeenCalled();
      expect([...test.associationStore.values()]).toEqual([test.originalAssociation]);
      expect(test.host.getSnapshot().controller!.saved).toEqual(test.saved);
      expect(test.engine.getResponse({ profile: 'off' }).data).toEqual(test.saved.response.data);
      returning.dispose();
    } finally { test.cleanup(); }
  });
  it('keeps a saved successor checkpoint while retired authority refuses its pending facts', async () => {
    const test = await restoredFixture();
    try {
      const lease = await test.configure(); let release!: () => void;
      test.holdHydration(new Promise<void>(resolve => { release = resolve; }));
      const saving = test.invoke(lease, 'save-owned'); await vi.waitFor(() => expect(test.hydrate).toHaveBeenCalledOnce());
      test.retireAuthority(); release(); await saving;
      expect(test.host.getSnapshot().controller!.saved!.draft.version).toBe(test.saved.draft.version + 1);
      expect(test.host.getSnapshot().controller!.saved!.response.data).toEqual(test.saved.response.data);
      expect(test.host.getSnapshot().nativeReadiness).not.toBe('ready');
      expect(test.host.getSnapshot().runtime).toBeUndefined();
      expect([...test.associationStore.values()]).toContainEqual(test.originalAssociation);
      lease.dispose();
    } finally { test.cleanup(); }
  });
  it('recovers and refreshes expired screening authority on Save progress after reauthentication without losing answers', async () => {
    const test = await restoredFixture(true);
    try {
      const lease = await test.configure(); test.advance(301_000);
      await test.invoke(lease, 'save-owned');
      expect(test.recover).toHaveBeenCalledOnce();
      expect(test.renewRun).toHaveBeenCalledOnce();
      const successor = test.host.getSnapshot().controller!.saved!;
      expect(successor.draft.id).toBe(test.saved.draft.id);
      expect(successor.draft.version).toBe(test.saved.draft.version + 1);
      expect(successor.response.data).toEqual(test.saved.response.data);
      expect(test.host.getSnapshot().nativeReadiness).toBe('ready');
      expect(test.associate).toHaveBeenCalledOnce();
      expect(test.associate.mock.calls[0][0].saved.draft.version).toBe(successor.draft.version);
      expect(test.hydrate).toHaveBeenCalledOnce();
      await test.invoke(lease, 'prepare');
      expect(test.prepare).toHaveBeenCalledOnce();
      expect(test.recover).toHaveBeenCalledOnce();
      expect(test.renewRun).toHaveBeenCalledOnce();
      lease.dispose();
    } finally { test.cleanup(); }
  });
});

describe('two-tier widget admission and Blocker 3 isolation', () => {
  it('enforces Tier 1 strict identity for SigningCeremony and ResponseReview and rejects impersonating domainWidgetModules', () => {
    const test = fixture(); test.host.dispose(); test.engine.dispose();
    const actual = JSON.parse(readFileSync(resolve(process.cwd(), 'tests/fixtures/native-signing-r5/native-bundle.json'), 'utf8')) as BundleExport;
    const resolved = dereferenceBundleExport(actual);
    const basePolicy: NativePackageSigningHostPolicy = {
      ...test.policy,
      bundle: actual,
      moduleId: actual.manifest.modules![0].id,
      definition: [...resolved.definitions.values()][0],
      locales: Object.values(actual.documents).filter(document => !!document && typeof document === 'object' && '$formspecLocale' in document) as LocaleDocument[],
      registryEntries: flattenRegistryEntries(resolved.registries).entries,
      readiness: { instance: 'draftReadiness', readyPath: 'ready', ownedPath: 'owned' },
      controller: { ...test.policy.controller, roles: {} },
      bindings: {},
      hostEvents: unexecutedHostEvents(actual, [...resolved.definitions.values()][0].url),
    };

    for (const widgetName of [SIGNING_CEREMONY_WIDGET_SHAPE.widgetName, RESPONSE_REVIEW_WIDGET_SHAPE.widgetName]) {
      const mutated = structuredClone(actual);
      const registry = Object.values(mutated.documents).find(document => !!document && typeof document === 'object' && '$formspecRegistry' in document) as unknown as {
        entries: { widgetShape?: { widgetName: string; props: object } }[];
      };
      const entry = registry.entries.find(candidate => candidate.widgetShape?.widgetName === widgetName)!;
      entry.widgetShape!.props = { type: 'object', additionalProperties: true };
      expect(() => createNativePackageSigningHost({
        ...basePolicy,
        bundle: mutated,
        registryEntries: flattenRegistryEntries(dereferenceBundleExport(mutated).registries).entries,
      })).toThrow('native-widget-shape-unadmitted');
    }

    for (const impersonatedName of ['SigningCeremony', 'signing-ceremony', 'ResponseReview', 'response-review']) {
      expect(() => createNativePackageSigningHost({
        ...basePolicy,
        domainWidgetModules: [{
          moduleId: basePolicy.moduleId,
          widgets: { [impersonatedName]: () => null },
        }],
      })).toThrow('native-widget-shape-unadmitted');
    }
  });

  it('admits Tier 2 structured panels and custom domainWidgetModules on policy.moduleId without throwing native-widget-shape-unadmitted', () => {
    const test = fixture(); test.host.dispose(); test.engine.dispose();
    const registryUrl = 'urn:test:tier2-registry';
    const surfaceUrl = 'urn:test:surface';
    const common = { version: '0.1.0', status: 'stable', description: 'Tier 2 widget test', compatibility: { formspecVersion: '>=1.0.0' } };
    const customWidgetShape = {
      widgetName: 'CustomSummaryWidget',
      props: { type: 'object', additionalProperties: false, properties: { heading: { type: 'string' } } },
      deliveryContractId: 'urn:test:contract:custom-summary:v1',
      renderedConfigNodes: [] as const,
    };
    const registry = {
      $formspecRegistry: '1.1',
      publisher: { name: 'Test' },
      published: '2026-01-01T00:00:00Z',
      entries: [
        { ...common, name: test.policy.moduleId, category: 'module', contributes: ['x-structured-panel', 'x-custom-summary'] },
        {
          ...common,
          name: 'x-structured-panel',
          category: 'widget',
          widgetShape: {
            widgetName: 'StructuredPanel',
            props: STRUCTURED_PANEL_CONFIG_SCHEMA,
            deliveryContractId: STRUCTURED_PANEL_DELIVERY_CONTRACT_ID,
            renderedConfigNodes: STRUCTURED_PANEL_RENDERED_CONFIG_NODES,
          },
        },
        {
          ...common,
          name: 'x-custom-summary',
          category: 'widget',
          widgetShape: customWidgetShape,
        },
      ],
    };
    const bundle: BundleExport = {
      ...test.policy.bundle,
      manifest: {
        ...test.policy.bundle.manifest,
        registries: [{ url: registryUrl }],
        surfaces: [{ url: surfaceUrl }],
        entrySurface: surfaceUrl,
      },
      documents: {
        ...test.policy.bundle.documents,
        [registryUrl]: registry,
        [surfaceUrl]: {
          $formspecSurface: '0.2',
          id: 'surface',
          entry: 'review',
          routes: [{
            id: 'review',
            path: '/',
            slots: [
              { id: 'panel-slot', slotType: 'module-widget', binding: { moduleId: test.policy.moduleId, widgetName: 'StructuredPanel', config: {} } },
              { id: 'custom-slot', slotType: 'module-widget', binding: { moduleId: test.policy.moduleId, widgetName: 'CustomSummaryWidget', config: { heading: 'Summary' } } },
            ],
          }],
        },
      },
    };
    const customComponent = () => null;
    const host = createNativePackageSigningHost({
      ...test.policy,
      bundle,
      registryEntries: flattenRegistryEntries(dereferenceBundleExport(bundle).registries).entries,
      domainWidgetModules: [{
        moduleId: test.policy.moduleId,
        widgets: { CustomSummaryWidget: customComponent },
        contracts: {
          CustomSummaryWidget: {
            deliveryContractId: customWidgetShape.deliveryContractId,
            registryEntryVersion: '0.1.0',
            renderedConfigNodes: [],
          },
        },
      }],
      allowedWidgetShapes: [customWidgetShape],
    });
    const moduleEntry = host.widgetModules.find(m => m.moduleId === test.policy.moduleId)!;
    expect(moduleEntry.widgets.CustomSummaryWidget).toBe(customComponent);
    expect(moduleEntry.widgets.StructuredPanel).toBeDefined();
    host.dispose();
  });

  it('enforces Blocker 3 isolation against Tier 2 and custom widgets even when signingScope is omitted', async () => {
    const test = fixture();
    expect(test.policy.signingScope).toBeUndefined();
    const lease = await test.prepared();
    const snapshot = test.host.getSnapshot();
    const marker = test.host.allocateSurfaceSessionMarker(snapshot.sessionGeneration);
    const visit = test.host.createSurfaceVisit(marker, snapshot.sessionGeneration);
    visit.activate();
    const ports = visit.bindRuntime();

    // Ceremony cohort source (content) must be accessible only to SigningCeremony on policy.moduleId
    const contentDescriptor = resolveDataSourceDescriptor(test.host.bundle.dataSources!, test.policy.bindings.content)!;
    // ResponseReview source (presentation) must be accessible only to ResponseReview on policy.moduleId
    const presentationDescriptor = resolveDataSourceDescriptor(test.host.bundle.dataSources!, test.policy.bindings.presentation)!;

    for (const badContext of [
      { moduleId: 'test', widgetName: 'StructuredPanel' },
      { moduleId: 'test', widgetName: 'CustomSummaryWidget' },
      { moduleId: 'x-other-module', widgetName: 'SigningCeremony' },
      { moduleId: 'test', widgetName: 'ResponseReview' }, // ResponseReview cannot read ceremony-only content source
    ]) {
      const req = {
        descriptor: contentDescriptor,
        context: {
          surfaceId: 'surface',
          surfaceRef: 'urn:test:surface',
          routeId: 'review',
          slotId: 'review',
          ...badContext,
          params: {},
          sessionGeneration: marker,
        },
      };
      expect(await ports.authorizeDataSource(req)).toEqual({ status: 'refused', reason: 'native-signing-scope-unadmitted' });
      expect(await ports.dataSourceLoader(req)).toEqual({ status: 'unavailable', reason: 'native-signing-scope-unadmitted' });
      expect(ports.dataSourceRevision(req)).toBeUndefined();
    }

    for (const badReviewContext of [
      { moduleId: 'test', widgetName: 'StructuredPanel' },
      { moduleId: 'test', widgetName: 'CustomSummaryWidget' },
      { moduleId: 'x-other-module', widgetName: 'ResponseReview' },
      { moduleId: 'test', widgetName: 'SigningCeremony' }, // SigningCeremony cannot read responseReview-only presentation source
    ]) {
      const req = {
        descriptor: presentationDescriptor,
        context: {
          surfaceId: 'surface',
          surfaceRef: 'urn:test:surface',
          routeId: 'review',
          slotId: 'review',
          ...badReviewContext,
          params: {},
          sessionGeneration: marker,
        },
      };
      expect(await ports.authorizeDataSource(req)).toEqual({ status: 'refused', reason: 'native-signing-scope-unadmitted' });
      expect(await ports.dataSourceLoader(req)).toEqual({ status: 'unavailable', reason: 'native-signing-scope-unadmitted' });
      expect(ports.dataSourceRevision(req)).toBeUndefined();
    }

    const signRole = test.policy.controller.roles.sign!;
    for (const badActionSource of [
      { ...signRole.widgetSource!, widgetName: 'StructuredPanel' },
      { ...signRole.widgetSource!, widgetName: 'ResponseReview' },
      { ...signRole.widgetSource!, moduleId: 'x-other-module', widgetName: 'SigningCeremony' },
    ]) {
      await expect(ports.widgetActionExecutor({
        document: signRole.document,
        actionRef: signRole.actionRef,
        invocationId: 'tier2-unadmitted-action',
        source: badActionSource,
        input: {},
      })).rejects.toThrow('native-signing-scope-unadmitted');
    }
    expect(test.sign).not.toHaveBeenCalled();

    visit.dispose(); lease.dispose(); test.host.dispose(); test.engine.dispose();
  });
});


describe('explicit signed current-check renewal', () => {
  async function signedRenewalFixture() {
    const issued = await hydrationFixture({ extraSource: true, taskSource: true });
    let now = 301_000; let freshAt = 0; let authorityCurrent = true;
    let holdRefresh: Promise<void> | undefined; let holdHydration: Promise<void> | undefined; let holdExchange: Promise<void> | undefined; let refusal: string | undefined; let loseReply = false;
    const credential = new AbortController();
    let run = issued.input.run;
    const history = structuredClone(run);
    const recover = vi.fn<NonNullable<ScreenerRetention['recover']>>(async request => { request.assertCurrent(); return { ...run, acceptance: null }; });
    const refresh = vi.fn<NonNullable<ScreenerRetention['refresh']>>(async request => {
      await holdRefresh; request.assertCurrent(); freshAt = now;
      run = { ...request.run, acceptance: { checkedAt: 'fresh', qualification: request.run.run.qualification },
        run: { ...request.run.run, revision: request.run.run.revision + 1, runId: 'fresh-owned-run' } };
      if (loseReply) { loseReply = false; throw new Error('refresh-reply-lost'); }
      return run;
    });
    const associate = vi.fn<ScreenerRetention['associate']>();
    const loadRun = vi.fn<NonNullable<ScreenerRetention['load']>>(async request => { request.assertCurrent(); return { ...run, acceptance: null }; });
    const hydrate = vi.fn<ScreenerHydration['hydrate']>(async request => {
      await holdHydration; request.assertCurrent();
      const check = () => { request.assertCurrent(); if (now - freshAt > 300_000) throw new Error('current-evidence-expired'); if (refusal && !['changed-findings', 'substituted-selector'].includes(refusal)) throw new Error(refusal); };
      check();
      const view = { ...issued.view, selection: { ...issued.view.selection, definitionUrl: request.saved.response.definitionUrl, definitionVersion: request.saved.response.definitionVersion }, draftId: request.saved.draft.id, draftVersion: request.saved.draft.version,
        candidateHash: await computeJcsSha256Digest(request.saved.response),
        results: issued.view.results.map(result => ({ status: 'qualified' as const, instanceName: result.instanceName, sourceRef: result.sourceRef, data: { eligible: refusal !== 'changed-findings' }, dataHash: 'qualified', evidenceRef: 'fresh-evidence', issuedAt: 'fresh', expiresAt: 'fresh-expiry' })) };
      return { view, nativeCurrentCheck: refusal === 'substituted-selector' ? { ...request.nativeCurrentCheck!, runId: 'substituted-run' } : request.nativeCurrentCheck, assertCurrent: request.assertCurrent, assertReady: check,
        refreshRequired: () => now - freshAt > 300_000, remainingMilliseconds: () => Math.max(0, 300_000 - (now - freshAt)) };
    });
    const test = fixture(true, undefined, policy => {
      policy.definition.instances!.facts = { readonly: true, source: 'screening', schema: { eligible: 'boolean' } };
      policy.definition.binds = [{ path: 'fullName', constraint: "@instance('facts').eligible", constraintMessage: 'Current check refused' }];
      policy.nativeScreener = { selectionKey: 'signed-checks', retention: { retain: vi.fn(), associate, recover, refresh, load: loadRun }, hydration: { hydrate },
        context: () => ({ identity: issued.input.identity, signal: credential.signal, assertCurrent() { if (!authorityCurrent) throw new Error('owner-retired'); } }) };
    }, undefined, { instanceSourceResolver: async () => ({ status: 'unavailable', reason: 'checks-pending' }) });
    const content = { source: test.policy.signingContext('en').source, locale: 'en', documentId: 'doc', signingIntent: 'urn:test:sign', declaration: 'Declaration',
      affirmationText: 'Affirmation', delegatedSigningNotice: 'Notice', paperAlternative: 'Paper', electronicConsent: {
        text: 'Consent', controlLabel: 'Consent', textRef: 'urn:test:consent', version: '1' } } satisfies SigningContent;
    // Consistency fixture at the signing port; cryptographic qualification is
    // covered by the existing delegated-response composition controls.
    const response = { ...test.response, authoredSignatures: [{ signatureProvider: 'urn:test:delegated' }],
      extensions: { 'x-formspec-signing-content': { content } } } as unknown as FormResponse;
    const signed: SignedResponseSigning = { draftKey: { formUrl: response.definitionUrl, formVersion: response.definitionVersion }, response, content,
      draft: { id: 'owned-id', version: 5, responseHash: await hashResponse(response) }, actor: { id: 'server-actor' },
      evidence: { draft_id: 'owned-id', draft_version: 5, form_version_id: 'publication', subject_ref: 'server-actor', status: 'in_progress', draft_state: response.data, canonical_response: response },
      verification: { mode: 'delegated-service-key', provider: 'urn:test:delegated', keyId: 'key' } };
    await test.host.restoreOwnedDraftAccess(signed, () => { if (!authorityCurrent) throw new Error('owner-retired'); }, 'signed');
    const lease = await test.host.configureRuntime({ engine: test.engine, definition: test.policy.definition, draftKey: signed.draftKey,
      claim: null, activeLocale: 'en', restoredResponse: response, restoredSigning: signed,
      exchangeEngine: async request => { await holdExchange; request.assertCurrent(); request.adopt(); test.replacements.push(request.engine as ReturnType<typeof createFormEngine>); } });
    await test.host.qualifyCurrentVisit!();
    expect(test.host.getSnapshot().runtime).toBeUndefined(); expect(refresh).not.toHaveBeenCalled();
    return { ...test, signed, lease, history, recover, refresh, hydrate, associate, loadRun,
      loseReply: () => { loseReply = true; }, retireCredential: () => credential.abort(),
      holdRefresh: (promise: Promise<void>) => { holdRefresh = promise; },
      holdHydration: (promise: Promise<void>) => { holdHydration = promise; }, holdExchange: (promise: Promise<void>) => { holdExchange = promise; }, retireOwner: () => { authorityCurrent = false; },
      refuse: (value: string) => { refusal = value; }, advance: (value: number) => { now = value; },
      cleanup() { cleanup(); lease.dispose(); test.host.dispose(); test.engine.dispose(); test.replacements.forEach(engine => engine.dispose()); } };
  }
  it('renews an expired signed restore from the actual shell before review runtime exists, without business writes', async () => {
    const test = await signedRenewalFixture();
    const original = JSON.stringify(test.signed); const payload = canonicalResponseSignedPayloadBytes(test.signed.response);
    // Isolate the shell caller from Surface document rendering: this boundary
    // deliberately blocks the child until checks have produced a review runtime.
    vi.spyOn(test.host, 'getStartupRoute').mockReturnValue({ entryHref: '/', requiresHostState: true, requiresScreener: true });
    const composition = createTestComposition({ definition: test.policy.definition });
    const boot = { host: test.host, composition, localeDocuments: [], initialLocale: 'en', moduleId: 'test' } as unknown as NativePackageBoot;
    composition.nativePackageRespondent = { load: async () => boot };
    render(createElement(NativePackageRuntime, { composition, config: departmentAppProfile }));
    try {
      const button = await screen.findByRole('button', { name: 'Renew checks for signed response' });
      expect(test.refresh).not.toHaveBeenCalled(); expect(test.host.getSnapshot().runtime).toBeUndefined();
      fireEvent.click(button);
      await vi.waitFor(() => expect(test.host.getSnapshot().runtime).toBeDefined());
      expect(test.refresh).toHaveBeenCalledOnce(); expect(test.associate).not.toHaveBeenCalled();
      const request = test.hydrate.mock.calls.at(-1)![0];
      expect(request.saved).toEqual(test.signed); expect(request.nativeCurrentCheck).toMatchObject({ runId: 'fresh-owned-run', runRevision: 2 });
      expect(test.host.getSnapshot().nativeReadiness).toBe('ready');
      expect(await test.load('review')).toMatchObject({ value: { state: { status: 'pending' } } });
      expect(await test.reviewData()).toMatchObject({ response: test.signed.response, presentation: { phase: 'before-submit', draft: { id: 'owned-id', version: 5 } } });
      expect(JSON.stringify(test.host.getSnapshot().controller!.signed)).toBe(original);
      expect(canonicalResponseSignedPayloadBytes(test.host.getSnapshot().controller!.signed!.response)).toEqual(payload);
      expect(test.history.run).toEqual(test.refresh.mock.calls[0][0].run.run);
      expect(test.history.selection).toEqual(test.refresh.mock.calls[0][0].run.selection);
      expect(test.saveDraft).not.toHaveBeenCalled(); expect(test.prepare).not.toHaveBeenCalled(); expect(test.sign).not.toHaveBeenCalled();
      expect(test.policy.controller.submitTransport!.submit).not.toHaveBeenCalled();
    } finally { test.cleanup(); window.history.replaceState(null, '', '/'); }
  });
  it.each(['owner', 'credential', 'visit', 'unmount', 'photo-current-proof', 'context-current-proof', 'expired-current-proof', 'substituted-selector'] as const)('refuses %s retirement or partial evidence during renewal and preserves the signature', async mode => {
    const test = await signedRenewalFixture();
    let release!: () => void; test.holdRefresh(new Promise<void>(resolve => { release = resolve; }));
    const first = test.host.renewSignedChecks!();
    const rejection = expect(first).rejects.toThrow();
    await vi.waitFor(() => expect(test.refresh).toHaveBeenCalledOnce());
    if (mode === 'owner') test.retireOwner();
    if (mode === 'credential') test.retireCredential();
    if (mode === 'visit') test.host.createSurfaceVisit('replacement', test.host.getSnapshot().sessionGeneration).activate();
    if (mode === 'unmount') test.lease.dispose();
    if (mode.includes('current-proof') || mode === 'substituted-selector') test.refuse(mode);
    release(); await rejection;
    expect(test.host.getSnapshot().nativeReadiness).not.toBe('ready'); expect(test.host.getSnapshot().runtime).toBeUndefined();
    expect(test.host.getSnapshot().controller!.signed).toEqual(test.signed);
    expect(test.saveDraft).not.toHaveBeenCalled(); expect(test.prepare).not.toHaveBeenCalled(); expect(test.sign).not.toHaveBeenCalled();
    test.cleanup();
  });
  it.each(['hydration', 'engine-exchange'] as const)('fences a completed review at the whole-operation deadline during %s and refuses late installation', async mode => {
    const test = await signedRenewalFixture();
    try {
      await test.host.renewSignedChecks!(); const data = await test.reviewData();
      test.host.reviewOptions.onReviewState!({ status: 'ready', contextIdentity: await responseReviewHash(data),
        responseHash: test.signed.draft.responseHash, actorRef: test.signed.actor.id, draft: { id: test.signed.draft.id, version: 5 }, locale: 'en', phase: 'before-submit' });
      test.advance(602_000); let release!: () => void;
      const held = new Promise<void>(resolve => { release = resolve; });
      if (mode === 'hydration') test.holdHydration(held); else test.holdExchange(held);
      const replacements = test.replacements.length;
      vi.useFakeTimers(); let ownerChecks = 0;
      // The outer action starts first. Model elapsed synchronous work before the
      // inner review qualifier starts its own deadline, reproducing the gap.
      test.assertOwner.mockImplementation(() => { if (++ownerChecks === 3) vi.advanceTimersByTime(1); });
      const renewal = test.host.renewSignedChecks!(); const rejected = expect(renewal).rejects.toThrow('native-facts-deadline');
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(NATIVE_SOURCE_OPERATION_MILLISECONDS - 1); await rejected;
      expect(test.host.getSnapshot().nativeReadiness).toBe('pending'); expect(test.host.getSnapshot().runtime).toBeUndefined();
      release(); await vi.advanceTimersByTimeAsync(0);
      expect(test.replacements).toHaveLength(replacements); expect(test.host.getSnapshot().runtime).toBeUndefined();
      expect(test.host.getSnapshot().nativeReadiness).toBe('pending'); expect(test.host.getSnapshot().controller!.signed).toEqual(test.signed);
      expect(test.saveDraft).not.toHaveBeenCalled(); expect(test.sign).not.toHaveBeenCalled();
    } finally { vi.useRealTimers(); test.cleanup(); }
  });
  it('recovers the owning latest run after a lost refresh reply before an explicit retry', async () => {
    const test = await signedRenewalFixture();
    try {
      test.loseReply(); await expect(test.host.renewSignedChecks!()).rejects.toThrow('refresh-reply-lost');
      expect(test.loadRun).not.toHaveBeenCalled(); expect(test.host.getSnapshot().runtime).toBeUndefined();
      await test.host.renewSignedChecks!();
      expect(test.loadRun).toHaveBeenCalledOnce(); expect(test.refresh.mock.calls[1][0].run.run.revision).toBe(2);
      expect(test.hydrate.mock.calls.at(-1)![0].nativeCurrentCheck?.runRevision).toBe(3);
      expect(test.host.getSnapshot().controller!.signed).toEqual(test.signed); expect(test.saveDraft).not.toHaveBeenCalled();
    } finally { test.cleanup(); }
  });
  it.each(['unchanged', 'changed-findings'] as const)('renews a completed signed review with %s findings', async mode => {
    const test = await signedRenewalFixture();
    try {
      await test.host.renewSignedChecks!();
      const data = await test.reviewData();
      test.host.reviewOptions.onReviewState!({ status: 'ready', contextIdentity: await responseReviewHash(data),
        responseHash: test.signed.draft.responseHash, actorRef: test.signed.actor.id, draft: { id: test.signed.draft.id, version: 5 }, locale: 'en', phase: 'before-submit' });
      const before = await test.load('review');
      test.advance(602_000); if (mode === 'changed-findings') test.refuse(mode);
      if (mode === 'unchanged') {
        await test.host.renewSignedChecks!(); expect(await test.load('review')).toEqual(before);
      } else {
        await expect(test.host.renewSignedChecks!()).rejects.toThrow('native-review-renewed-assent-required');
        expect(await test.load('review')).toMatchObject({ value: { state: { status: 'pending' } } });
      }
      expect(test.refresh).toHaveBeenCalledTimes(2); expect(test.host.getSnapshot().controller!.signed).toEqual(test.signed);
      expect(test.sign).not.toHaveBeenCalled(); expect(test.saveDraft).not.toHaveBeenCalled();
    } finally { test.cleanup(); }
  });
  it('coalesces concurrent explicit renewal for the exact unchanged signed identity', async () => {
    const test = await signedRenewalFixture(); let release!: () => void;
    test.holdRefresh(new Promise<void>(resolve => { release = resolve; }));
    try {
      const first = test.host.renewSignedChecks!(); const second = test.host.renewSignedChecks!();
      await vi.waitFor(() => expect(test.refresh).toHaveBeenCalledOnce()); release();
      await Promise.all([first, second]); expect(test.refresh).toHaveBeenCalledOnce();
      expect(test.host.getSnapshot().controller!.signed).toEqual(test.signed);
    } finally { test.cleanup(); }
  });
});


it.each(['exact', 'owner', 'publication', 'marker', 'response', 'retired'] as const)(
  'keeps initialized-only restoration separate from saved/signing authority: %s', mode => {
    const test = fixture(false, undefined, undefined, 'server-actor');
    const key = { formUrl: test.policy.definition.url, formVersion: test.policy.definition.version, subjectRef: 'server-actor' };
    const initialization = { draftId: 'empty-owned-draft', draftVersion: 1, formVersionId: 'publication',
      subjectRef: 'server-actor', isInitializationOnly: true };
    if (mode === 'owner') initialization.subjectRef = 'other';
    if (mode === 'publication') initialization.formVersionId = 'other';
    if (mode === 'marker') initialization.isInitializationOnly = false;
    const candidate = mode === 'response' ? { ...initialization, response: test.response } : initialization;
    const current = () => { if (mode === 'retired') throw new Error('retired'); };
    if (mode === 'exact') {
      expect(() => test.host.restoreOwnedInitializationAccess(key, candidate, current)).not.toThrow();
      expect(test.policy.assertOwner).toHaveBeenCalledWith(key, 'server-actor');
    } else expect(() => test.host.restoreOwnedInitializationAccess(key, candidate, current)).toThrow();
    expect(test.host.getSnapshot().controller).toBeUndefined();
    expect(test.host.getSnapshot().runtime).toBeUndefined();
    expect(test.saveDraft).not.toHaveBeenCalled(); expect(test.prepare).not.toHaveBeenCalled(); expect(test.sign).not.toHaveBeenCalled();
    test.host.dispose(); test.engine.dispose();
  });
