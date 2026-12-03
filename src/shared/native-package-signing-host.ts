import { cloneJsonValue } from './exact-json.ts';
import { createSubmitFailureReporter } from './submit-diagnostic.ts';
import { assembleNativeTaskPrefill } from './native-task-prefill.ts';
import { NATIVE_SOURCE_OPERATION_MILLISECONDS } from './native-operation-budget.ts';
import { admitNativeHostEvents, type NativeHostEventCapability } from './native-host-events.ts';
import type { NativeStructuredPanelWidget } from '../config/native-package-signing.ts';
import { abortable } from './abortable.ts';
import { createNativeInitialDataSourceRuntime, type NativeInitialDataSourcePorts } from './native-initial-data-source.ts';
export type { NativeInitialDataSourcePorts } from './native-initial-data-source.ts';
import { createProtectedScreenerRoutes } from './protected-screener-routes.ts';
import { signingScopeAllows, type NativeSigningScopeIdentity } from './native-signing-scope.ts';
import { assertSynchronousGuard } from './synchronous-guard.ts';
import { canonicalJsonIdentity as canonicalize } from './exact-json.ts';
import { createFormEngine, preactReactiveRuntime, type IFormEngine, type RegistryEntry } from '@formspec-org/engine/render';
import type { SemanticControlScope } from '@formspec-org/react';
import { captureResponseFieldMetadata, composeSurfaceApp, matchRoute, routeHref, createThemeAuthority, createWidgetRegistry, dataSourceAvailableToWidget, dereferenceBundleExport, flattenRegistryEntries, planMatchedRoute, resolveDataSourceDescriptor, type BundleExport, type DataSourceDescriptor, type SlotPlan, type SurfaceStaticAssetResolver } from '@formspec-org/surface';
import { RESPONSE_REVIEW_WIDGET_SHAPE, SIGNING_CEREMONY_WIDGET_SHAPE, STRUCTURED_PANEL_CONFIG_SCHEMA, STRUCTURED_PANEL_DELIVERY_CONTRACT_ID, STRUCTURED_PANEL_RENDERED_CONFIG_NODES, WORKFLOW_WIDGET_SHAPES, responseReviewHash, starterWidgetModule, type ResponseReviewData, type ResponseReviewOptions, type ResponseReviewState, type SurfaceWidgetModule } from '@formspec-org/surface-react';
import { targetDefinitionMatches, type FormDefinition, type FormResponse, type LocaleDocument, type ScreenerDocument, type ValidationReport, type ValidationProfile } from '@formspec-org/types';
import type { AttachmentStore } from '../ports/attachment-store.ts';
import type { DraftKey, RecoveredDraftInitialization } from '../ports/draft-store.ts';
import type { RespondentOwnedRuntimeInput, RespondentOwnedRuntime, RespondentSubmittedRuntimeInput } from '../app/RespondentRuntime.tsx';
import { createResponseActionController, assertSavedResponseDraftEvidence, assertRestoredSignedResponseEvidence, type ResponseActionControllerConfig, type ResponseActionControllerSnapshot } from './response-action-controller.ts';
import { createFrozenHostStateDataSourceRuntime } from './frozen-host-state-data.ts';
import { createNativeScreenerCoordinator, type NativeScreenerCoordinatorConfig } from './native-screener-coordinator.ts';
import { createEvaluationInstanceResolver } from './evaluation-instance-resolver.ts';
import { replaceNativeFormEngine } from './native-engine-replacement.ts';
import { computeJcsSha256Digest } from '../adapters/http/response-action-ledger.ts';
import type { HydratedEvaluationCandidate, SavedCandidateHydration } from '../ports/evaluation-hydration.ts';
import type { SavedResponseDraft, SignedResponseSigning } from '../ports/response-signing.ts';
import type { ApplicantCaseDetail, ApplicantStatusResource, StatusReader } from '../ports/status-reader.ts';
import { generateIdempotencyKey } from './idempotency-key.ts';
import { createNativeQualificationReporter, type NativeQualificationStage } from '../composition/native-package-action-diagnostic.ts';

export type NativeInitialDataSourceFactory = (context: {
  readonly bundle: ReturnType<typeof dereferenceBundleExport>;
  /** Exact admitted export, including Component and every manifested document family. */
  readonly bundleExport: BundleExport;
  readonly definition: FormDefinition;
  readonly publication: { readonly formId: string; readonly formVersionId: string };
  readonly sessionGeneration: string;
  readonly assertCurrent: () => void;
}) => NativeInitialDataSourcePorts;

export type WidgetShapeDeclaration = NonNullable<RegistryEntry['widgetShape']>;

export interface NativePackageSigningHostPolicy {
  bundle: BundleExport;
  moduleId: string;
  signingScope?: NativeSigningScopeIdentity;
  /** Explicit deployment module pins; omission preserves the single signing-module host. */
  modules?: readonly { id: string; version: string }[];
  structuredPanelWidgets?: readonly NativeStructuredPanelWidget[];
  /** Custom domain widget modules admitted alongside starter widget modules. */
  domainWidgetModules?: readonly SurfaceWidgetModule[];
  /** Additional admitted widget shape declarations for Tier 2 widgets. */
  allowedWidgetShapes?: readonly WidgetShapeDeclaration[];
  staticAssets?: readonly { kind: 'image'; source: string }[];
  definition: FormDefinition;
  registryEntries: readonly RegistryEntry[];
  locales: readonly LocaleDocument[];
  controller: Omit<ResponseActionControllerConfig, 'context' | 'restoredResponse' | 'validateFrozenResponse' | 'reviewReady' | 'signingContext' | 'buildHandoff'>;
  buildHandoff?: (response: FormResponse, report: ValidationReport,
    context: Pick<RespondentOwnedRuntimeInput, 'draftKey' | 'claim'>) => ReturnType<NonNullable<ResponseActionControllerConfig['buildHandoff']>>;
  publication: { formId: string; formVersionId: string };
  responseId?: string;
  initialLocale: string;
  clearDraftAccess: (key: DraftKey) => Promise<void>;
  /** Qualified host pins; this function must not derive pins from widget input. */
  signingContext: (locale: string) => ReturnType<ResponseActionControllerConfig['signingContext']>;
  semanticScope: (responseId: string, renderInstance: number) => SemanticControlScope;
  applicationReadiness?: { instance: string; canStartPath: string; startedPath: string; persistentSavingPath: string };
  readiness: { instance: string; readyPath: string; ownedPath: string; prepareReadyPath?: string };
  bindings: Readonly<Record<string, { catalogRef: string; sourceRef: string }>>;
  /** Resolved mapped action labels from the exact admitted Locale. */
  actionLabels: (locale: string) => Readonly<Record<string, string>>;
  validatePayload: Parameters<typeof createFrozenHostStateDataSourceRuntime>[0]['validatePayload'];
  attachmentStore: AttachmentStore;
  assertOwner: (key: DraftKey, actor: string) => void;
  /** Owner-supplied retirement; never clear unresolved operation metadata here. */
  invalidateAuthority: (reason: 'edit' | 'locale' | 'clear' | 'dispose', key: DraftKey | undefined) => void;
  /** Explicit maintained Response digest profile, independent of review context identity. */
  reviewResponseDigest: (response: FormResponse) => Promise<string>;
  canonicalResponseHandoffBytes: NonNullable<ResponseReviewOptions['canonicalResponseHandoffBytes']>;
  createEngine?: typeof createFormEngine;
  /** Explicit trusted native policy. Omission preserves the existing host behavior. */
  nativeScreener?: NativeScreenerCoordinatorConfig;
  /** Trusted external pre-mount sources; business/scenario values remain outside Web. */
  initialDataSources?: NativeInitialDataSourceFactory;
  hostEvents?: readonly NativeHostEventCapability[];
  /** Trusted host policy; allowedTargets alone does not grant or restrict route access. */
  /** Explicit checked saved-candidate source; cannot substitute for entry Screener evidence. */
  candidateHydration?: SavedCandidateHydration;
  /** Optional applicant case status reader for embedded status widgets. */
  statusReader?: StatusReader;
  /** Optional pre-resolved applicant status payload for embedded status widgets. */
  applicantStatus?: Readonly<Record<string, unknown>> | null;
  /** Optional slot/module/source binding for embedded applicant status widgets. */
  applicantStatusSlot?: {
    readonly moduleId?: string;
    readonly slotId?: string;
    readonly sourceRef?: string;
  };
  /** Internal admitted sites whose Definition and Component match this owned form. */
  ownedDraftRestorationSites?: readonly { surfaceRef: string; routeId: string; slotId: string }[];
  screenerEntryGate?: { readonly protectedTargets: readonly string[] };
}

/** One host session survives form-route unmount. Renderer leases never own the ceremony. */
export function createNativePackageSigningHost(policy: NativePackageSigningHostPolicy) {
  if (policy.nativeScreener && policy.candidateHydration) throw new Error('native-candidate-hydration-selection-ambiguous');
  const selectedHydration = policy.candidateHydration;
  const selectedStatusReader = policy.statusReader;
  const selectedDomainWidgetModules = policy.domainWidgetModules
    ? Object.freeze(policy.domainWidgetModules.map(module => Object.freeze({
        moduleId: module.moduleId,
        widgets: Object.freeze({ ...module.widgets }),
        ...(module.contracts ? { contracts: cloneJsonValue(module.contracts) } : {}),
      })))
    : undefined;
  policy = { ...policy, candidateHydration: selectedHydration ? Object.freeze({
    qualifySaved: selectedHydration.qualifySaved.bind(selectedHydration),
    retireFacts: selectedHydration.retireFacts.bind(selectedHydration),
    dispose: selectedHydration.dispose.bind(selectedHydration),
  }) : undefined, statusReader: selectedStatusReader ? Object.freeze({
    readStatus: selectedStatusReader.readStatus.bind(selectedStatusReader),
  }) : undefined, applicantStatus: policy.applicantStatus !== undefined ? cloneJsonValue(policy.applicantStatus) : undefined, screenerEntryGate: policy.screenerEntryGate ? cloneJsonValue(policy.screenerEntryGate) : undefined, signingScope: policy.signingScope ? cloneJsonValue(policy.signingScope) : undefined, modules: cloneJsonValue(policy.modules), structuredPanelWidgets: cloneJsonValue(policy.structuredPanelWidgets), domainWidgetModules: selectedDomainWidgetModules, allowedWidgetShapes: policy.allowedWidgetShapes ? cloneJsonValue(policy.allowedWidgetShapes) : undefined, staticAssets: cloneJsonValue(policy.staticAssets), bundle: cloneJsonValue(policy.bundle), definition: cloneJsonValue(policy.definition),
    registryEntries: cloneJsonValue(policy.registryEntries), locales: cloneJsonValue(policy.locales), bindings: cloneJsonValue(policy.bindings),
    applicationReadiness: cloneJsonValue(policy.applicationReadiness), readiness: cloneJsonValue(policy.readiness), publication: cloneJsonValue(policy.publication),
    nativeScreener: policy.nativeScreener ? Object.freeze({ ...policy.nativeScreener }) : undefined,
    controller: { ...policy.controller, roles: cloneJsonValue(policy.controller.roles) } };
  freezeMetadata(policy.structuredPanelWidgets); freezeMetadata(policy.allowedWidgetShapes); freezeMetadata(policy.modules); freezeMetadata(policy.staticAssets); freezeMetadata(policy.bundle); freezeMetadata(policy.definition); freezeMetadata(policy.registryEntries); freezeMetadata(policy.locales);
  if (policy.domainWidgetModules) { for (const module of policy.domainWidgetModules) freezeMetadata(module.contracts); }
  freezeMetadata(policy.signingScope); freezeMetadata(policy.screenerEntryGate); freezeMetadata(policy.applicantStatus);
  freezeMetadata(policy.bindings); freezeMetadata(policy.readiness); freezeMetadata(policy.publication); freezeMetadata(policy.controller.roles);
  const bundle = dereferenceBundleExport(policy.bundle);
  const flattened = flattenRegistryEntries(bundle.registries);
  const loadedLocales = Object.values(policy.bundle.documents).filter(document => !!document && typeof document === 'object' && '$formspecLocale' in document);
  const selectedDefinitions = policy.bundle.manifest.definitions?.filter(reference => reference.url === policy.definition.url) ?? [];
  if (selectedDefinitions.length !== 1
    || selectedDefinitions[0].version !== undefined && selectedDefinitions[0].version !== policy.definition.version
    || !same(bundle.definitions.get(policy.definition.url), policy.definition)
    || flattened.diagnostics.length || !same(flattened.entries, policy.registryEntries)
    || loadedLocales.length !== policy.locales.length || policy.locales.some(document => loadedLocales.filter(loaded => same(loaded, document)).length !== 1)
    || !policy.bundle.manifest.modules?.some(module => module.id === policy.moduleId && module.version === '0.1.0')) throw new Error('native-resource-unadmitted');
  const modulePins = policy.modules ?? [{ id: policy.moduleId, version: '0.1.0' }];
  if (!modulePins.length || new Set(modulePins.map(module => module.id)).size !== modulePins.length
    || !modulePins.some(module => module.id === policy.moduleId)
    || policy.modules && policy.bundle.manifest.modules?.length !== modulePins.length
    || modulePins.some(pin => policy.bundle.manifest.modules?.filter(module => same(module, pin)).length !== 1)) throw new Error('native-resource-unadmitted');
  const panelPins = policy.structuredPanelWidgets ?? [];
  if (policy.structuredPanelWidgets && (!panelPins.length || new Set(panelPins.map(pin => pin.moduleId)).size !== panelPins.length
    || panelPins.some(pin => !modulePins.some(module => module.id === pin.moduleId)
      || !['0.1.0', '0.1.1', '0.1.2'].includes(pin.registryEntryVersion)))) throw new Error('native-resource-unadmitted');
  const reservedSigningWidgetNames = new Set([
    SIGNING_CEREMONY_WIDGET_SHAPE.widgetName,
    RESPONSE_REVIEW_WIDGET_SHAPE.widgetName,
    'signing-ceremony',
    'x-signing-ceremony',
    'response-review',
    'x-response-review',
  ]);
  if (policy.domainWidgetModules) {
    for (const domainModule of policy.domainWidgetModules) {
      const keys = [
        ...Object.keys(domainModule.widgets ?? {}),
        ...Object.keys(domainModule.contracts ?? {}),
      ];
      if (keys.some(key => reservedSigningWidgetNames.has(key))) {
        throw new Error('native-widget-shape-unadmitted');
      }
    }
  }
  const panelVersions = new Map(panelPins.map(pin => [pin.moduleId, pin.registryEntryVersion]));
  const registerModules = (review?: ResponseReviewOptions): SurfaceWidgetModule[] => {
    const baseModules = modulePins.map(module => starterWidgetModule(module.id, {
      ...(module.id === policy.moduleId && review ? { responseReview: review } : {}),
      ...(panelVersions.has(module.id) ? {
        structuredPanelRegistryEntryVersion: panelVersions.get(module.id),
      } : {}),
    }));
    if (!policy.domainWidgetModules?.length) return baseModules;
    const byId = new Map<string, SurfaceWidgetModule>(
      baseModules.map(module => [module.moduleId, {
        moduleId: module.moduleId,
        widgets: { ...module.widgets },
        ...(module.contracts ? { contracts: { ...module.contracts } } : {}),
      }]),
    );
    for (const domainModule of policy.domainWidgetModules) {
      const existing = byId.get(domainModule.moduleId);
      if (existing) {
        byId.set(domainModule.moduleId, {
          moduleId: existing.moduleId,
          widgets: { ...existing.widgets, ...domainModule.widgets },
          ...(existing.contracts || domainModule.contracts
            ? { contracts: { ...existing.contracts, ...domainModule.contracts } }
            : {}),
        });
      } else {
        byId.set(domainModule.moduleId, {
          moduleId: domainModule.moduleId,
          widgets: { ...domainModule.widgets },
          ...(domainModule.contracts ? { contracts: { ...domainModule.contracts } } : {}),
        });
      }
    }
    return [...byId.values()];
  };
  const widgets = createWidgetRegistry({ registryEntries: flattened.entries, modules: registerModules() });
  const app = composeSurfaceApp(bundle.surfaces, { entrySurface: bundle.entrySurface });
  const staticAssetResolver: SurfaceStaticAssetResolver | undefined = policy.staticAssets ? request => {
    if (request.kind !== 'image' || !policy.staticAssets!.some(pin => pin.kind === request.kind && pin.source === request.source)) return { status: 'refused' };
    let url: URL;
    try { url = new URL(request.source); } catch { return { status: 'refused' }; }
    if (url.protocol !== 'https:' || url.username || url.password || url.hash) return { status: 'refused' };
    const declared = app.routes.some(handle => handle.surfaceId === request.site.surfaceId && handle.routeId === request.site.routeId
      && handle.route.slots?.some(slot => slot.id === request.site.slotId && slot.slotType === 'static-content'
        && 'kind' in slot.binding && slot.binding.kind === request.kind
        && 'content' in slot.binding && slot.binding.content === request.source));
    return declared ? { status: 'admitted', source: request.source } : { status: 'refused' };
  } : undefined;
  const initialDataSites: { descriptor: DataSourceDescriptor; handle: typeof app.routes[number]; slotId: string; definitionRef: string }[] = [];
  const ownedDraftFormRoutes = new Set<typeof app.routes[number]>();
  const requiredHostRoutes = new Set<typeof app.routes[number]>();
  const supportedEntryRoutes = new Set<typeof app.routes[number]>();
  const entryScreenerSlots: Extract<SlotPlan<unknown>, { slotType: 'screener' }>[] = [];
  const screenerRoutes = new Map<typeof app.routes[number], readonly ScreenerDocument[]>();
  const signedReviewRoutes = new Set<typeof app.routes[number]>();
  const submitSource = policy.controller.roles.submit?.widgetSource;
  for (const handle of app.routes) {
    const plan = planMatchedRoute({ handle, app, definitions: bundle.definitions, experiences: bundle.experiences,
      registryEntries: flattened.entries, widgets, dataSources: bundle.dataSources, mappings: bundle.mappings, surfaceRef: bundle.surfaceRefs?.get(handle.surface),
      responseActions: bundle.responseActions, themeAuthority: createThemeAuthority({ tenantTheme: bundle.tenantTheme }),
      staticAssetResolver, screenerHandles: bundle.screenerHandles,
      hasExecutor: true, hasWidgetActionExecutor: true });
    if (plan.slots.some(slot => slot.slotType === 'embed-route'
      && [...walkAdmittedSlots(slot.slots)].some(child => child.slotType === 'definition-form'))) {
      throw new Error('native-embedded-form-unsupported');
    }
    const slots = [...walkAdmittedSlots(plan.slots)];
    for (const slot of slots) {
      if (slot.slotType !== 'definition-form' || !slot.initialData) continue;
      if (slot.status !== 'ready' || !slot.definition || slot.initialData.status !== 'ready') throw new Error('native-initial-data-binding-unavailable');
      initialDataSites.push({ descriptor: slot.initialData.descriptor, handle, slotId: slot.slotId, definitionRef: slot.definition.url });
    }
    if (submitSource && handle.surfaceId === submitSource.route.surfaceId
      && bundle.surfaceRefs?.get(handle.surface) === submitSource.route.surfaceRef
      && handle.routeId === submitSource.route.routeId && handle.route.routeClass === submitSource.route.routeClass
      && slots.some(slot => slot.slotType === 'module-widget' && slot.slotId === submitSource.slotId
        && slot.key.moduleId === submitSource.moduleId && slot.key.widgetName === submitSource.widgetName
        && slot.actionOutputs.some(output => output.name === submitSource.outputName
          && output.actionRef === policy.controller.roles.submit?.actionRef && !!output.action))) signedReviewRoutes.add(handle);
    if (slots.some(slot => slot.slotType === 'module-widget' && slot.dataInputs.some(input => input.required && input.descriptor?.source.kind === 'host-state'))) requiredHostRoutes.add(handle);
    if (policy.ownedDraftRestorationSites?.some(site => site.surfaceRef === bundle.surfaceRefs?.get(handle.surface)
      && site.routeId === handle.routeId && slots.some(slot => slot.slotType === 'definition-form' && slot.status === 'ready'
        && slot.slotId === site.slotId && same(slot.definition, policy.definition)))) ownedDraftFormRoutes.add(handle);
    if (handle === app.entry) entryScreenerSlots.push(...slots.filter((slot): slot is Extract<SlotPlan<unknown>, { slotType: 'screener' }> => slot.slotType === 'screener'));
    const screeners = slots.flatMap(slot => slot.slotType === 'screener' && slot.status === 'ready' && slot.screener ? [slot.screener.document] : []);
    if (screeners.length && !slots.some(slot => slot.slotType === 'definition-form' || slot.slotType === 'module-widget')) screenerRoutes.set(handle, Object.freeze(screeners));
    if (slots.some(slot => (slot.slotType === 'definition-form' || slot.slotType === 'screener') && slot.status === 'ready')) supportedEntryRoutes.add(handle);
    for (const slot of slots) {
      if (slot.slotType !== 'module-widget') continue;
      if (slot.resolution.status !== 'resolved' || !slot.resolution.declared) throw new Error('native-widget-unadmitted');
      const isCeremonyWidget = slot.key.widgetName === SIGNING_CEREMONY_WIDGET_SHAPE.widgetName
        || slot.key.widgetName === 'signing-ceremony'
        || slot.key.widgetName === 'x-signing-ceremony';
      const isReviewWidget = slot.key.widgetName === RESPONSE_REVIEW_WIDGET_SHAPE.widgetName
        || slot.key.widgetName === 'response-review'
        || slot.key.widgetName === 'x-response-review';
      if (isCeremonyWidget || isReviewWidget) {
        const expectedShape = isCeremonyWidget ? SIGNING_CEREMONY_WIDGET_SHAPE : RESPONSE_REVIEW_WIDGET_SHAPE;
        if (slot.key.moduleId !== policy.moduleId
          || slot.key.widgetName !== expectedShape.widgetName
          || !same(slot.resolution.entry?.widgetShape, expectedShape)) {
          throw new Error('native-widget-shape-unadmitted');
        }
        continue;
      }
      const candidateShape = slot.resolution.entry?.widgetShape;
      if (!candidateShape) throw new Error('native-widget-shape-unadmitted');
      const isStructuredPanel = candidateShape.deliveryContractId === STRUCTURED_PANEL_DELIVERY_CONTRACT_ID
        && same(candidateShape.props, STRUCTURED_PANEL_CONFIG_SCHEMA)
        && same(candidateShape.renderedConfigNodes, STRUCTURED_PANEL_RENDERED_CONFIG_NODES);
      const isWorkflowWidget = WORKFLOW_WIDGET_SHAPES.some(shape =>
        candidateShape.widgetName === shape.widgetName
        && candidateShape.deliveryContractId === shape.deliveryContractId
        && same(candidateShape.props, shape.props)
        && same(candidateShape.renderedConfigNodes, shape.renderedConfigNodes));
      const isAllowedShape = policy.allowedWidgetShapes?.some(allowed => same(candidateShape, allowed)) ?? false;
      const isDomainWidget = policy.domainWidgetModules?.some(module => module.moduleId === slot.key.moduleId
        && Object.hasOwn(module.widgets, slot.key.widgetName)) ?? false;
      if (!isStructuredPanel && !isWorkflowWidget && !isAllowedShape && !isDomainWidget && slot.key.moduleId === policy.moduleId) {
        throw new Error('native-widget-shape-unadmitted');
      }
    }
  }
  if (initialDataSites.length && !policy.initialDataSources) throw new Error('native-initial-data-source-capability-unavailable');
  if (entryScreenerSlots.length && (!policy.nativeScreener || !policy.screenerEntryGate)) throw new Error('native-entry-screener-completion-unavailable');
  // A native Screener configuration on a routed app needs a screener slot on its entry Surface: without one the
  // Screener never completes through its retention port, and every qualification fails later as an unavailable run.
  const entrySurfaceRoutes = app.entry ? app.routes.filter(handle => handle.surface === app.entry!.surface) : [];
  if (policy.nativeScreener && app.entry && !entrySurfaceRoutes.some(handle => handle.route.slots?.some(slot => slot.slotType === 'screener'))) {
    throw new Error(`native-entry-screener-unbound: entry Surface ${bundle.surfaceRefs?.get(app.entry.surface) ?? app.entry.surfaceId} has no screener slot on any route (${entrySurfaceRoutes.map(handle => handle.routeId).join(', ')})`);
  }
  if (!!policy.applicationReadiness !== !!policy.controller.applicationLifecycle || !!policy.applicationReadiness !== !!policy.controller.roles.startApplication
    || policy.controller.applicationLifecycle && policy.controller.applicationLifecycle.capabilities.formVersionId !== policy.publication.formVersionId) throw new Error('native-application-policy-unadmitted');
  if (policy.applicationReadiness) {
    const paths = policy.applicationReadiness; const scratch = policy.definition.instances?.[paths.instance];
    if (scratch?.readonly !== false || [paths.canStartPath, paths.startedPath, paths.persistentSavingPath].some(path => atPath(scratch.data, path) !== false)
      || new Set([paths.canStartPath, paths.startedPath, paths.persistentSavingPath]).size !== 3
      || (paths.instance === policy.readiness.instance && [paths.canStartPath, paths.startedPath, paths.persistentSavingPath].some(path => [policy.readiness.readyPath, policy.readiness.ownedPath].includes(path)))) throw new Error('native-application-readiness-unadmitted');
  }
  const scratch = policy.definition.instances?.[policy.readiness.instance];
  if (scratch?.readonly !== false || policy.readiness.readyPath === policy.readiness.ownedPath
    || atPath(scratch.data, policy.readiness.readyPath) !== false || atPath(scratch.data, policy.readiness.ownedPath) !== false) throw new Error('native-readiness-unadmitted');
  const preparePath = policy.readiness.prepareReadyPath;
  if (preparePath !== undefined && (!preparePath.trim() || [policy.readiness.readyPath, policy.readiness.ownedPath].includes(preparePath)
    || atPath(scratch.data, preparePath) !== false || policy.applicationReadiness?.instance === policy.readiness.instance
      && [policy.applicationReadiness.canStartPath, policy.applicationReadiness.startedPath, policy.applicationReadiness.persistentSavingPath].includes(preparePath))) throw new Error('native-prepare-readiness-unadmitted');
  for (const admission of Object.values(policy.controller.roles)) {
    if (!admission || !same(policy.bundle.documents[admission.artifactRef], admission.document)
      || bundle.responseActions.filter(document => same(document, admission.document)).length !== 1) {
      throw new Error('native-action-unadmitted');
    }
  }
  const hostEvents = admitNativeHostEvents({ documents: policy.bundle.documents, definitionUrl: policy.definition.url,
    controllerActions: Object.values(policy.controller.roles).filter(value => value !== undefined), capabilities: policy.hostEvents });
  const catalogs = bundle.dataSources ?? [];
  const entries = Object.entries(policy.bindings).map(([name, binding]) => {
    const descriptor = resolveDataSourceDescriptor(catalogs, binding);
    const producer = ['definition', 'presentation'].includes(name) ? 'admitted-response-review' : 'admitted-signing-cohort';
    if (!descriptor || descriptor.source.runtime.provenance.source !== `${producer}:${name}`) throw new Error('native-source-unadmitted');
    return { name, descriptor };
  });
  if (initialDataSites.some(site => entries.some(entry => site.descriptor.catalogRef === entry.descriptor.catalogRef
    && site.descriptor.sourceRef === entry.descriptor.sourceRef))) throw new Error('native-initial-data-source-ownership-ambiguous');
  let application: ResponseActionControllerSnapshot['application'];
  let applicationLookup: ResponseActionControllerSnapshot['applicationLookup'];
  let checkpointState: 'unsaved' | 'saving' | 'saved' | 'failed' = 'unsaved';
  let pendingCheckpoint = false;
  const applicationFlags = () => {
    const paths = policy.applicationReadiness; const capabilities = policy.controller.applicationLifecycle?.capabilities;
    if (!rendererEngine || !paths || !capabilities) return;
    rendererEngine.setInstanceValue(paths.instance, paths.canStartPath, capabilities.earlyCaseCreation && !applicationLookup);
    rendererEngine.setInstanceValue(paths.instance, paths.startedPath, !!application);
    rendererEngine.setInstanceValue(paths.instance, paths.persistentSavingPath, capabilities.persistentSaving);
  };
  let controller: ReturnType<typeof createResponseActionController> | undefined;
  let input: RespondentOwnedRuntimeInput | undefined;
  let rendererEngine: IFormEngine | undefined;
  let rendererLease: { active: boolean; exchange: RespondentOwnedRuntimeInput['exchangeEngine']; rebind: (engine: IFormEngine) => void } | undefined;
  let nativeLifetime = new AbortController();
  let nativeStage: AbortController | undefined;
  let qualificationSequence = 0;
  let nativeReadiness: 'pending' | 'ready' | 'needs-save' | 'expired' | undefined = policy.nativeScreener || policy.candidateHydration ? 'pending' : undefined;
  let nativeCandidate: { saved: SavedResponseDraft; facts: HydratedEvaluationCandidate } | undefined;
  let candidateExpiry: ReturnType<typeof setTimeout> | undefined;
  const clearCandidateExpiry = () => { if (candidateExpiry !== undefined) clearTimeout(candidateExpiry); candidateExpiry = undefined; };
  function prepareCandidateCurrent(): boolean {
    return !!nativeCandidate && nativeReadiness === 'ready' && !['saveInitial', 'saveOwned'].includes(publicSnapshot?.phase ?? '')
      && sameSavedDraft(publicSnapshot?.saved, nativeCandidate.saved);
  }
  function currentPrepareFacts(): boolean {
    if (!prepareCandidateCurrent()) return false;
    try { nativeCandidate!.facts.assertReady(); return true; } catch { return false; }
  }
  function prepareReady(): boolean {
    if (!currentPrepareFacts()) return false;
    try {
      const remaining = nativeCandidate!.facts.remainingMilliseconds?.();
      return remaining === Infinity || typeof remaining === 'number' && Number.isFinite(remaining) && remaining > 0;
    } catch { return false; }
  }
  function factsUnavailable(elapsedExpiry = false) {
    let expired = elapsedExpiry;
    try { expired ||= nativeCandidate?.facts.refreshRequired?.() === true; } catch { /* Authority retirement stays unavailable. */ }
    nativeReadiness = expired ? 'expired' : 'pending'; emit();
  }
  function prepareFlags() {
    if (policy.readiness.prepareReadyPath !== undefined) rendererEngine?.setInstanceValue(policy.readiness.instance,
      policy.readiness.prepareReadyPath, !native || prepareReady());
  }
  function observeCandidateLifetime() {
    clearCandidateExpiry();
    const candidate = nativeCandidate; const authority = authorityGeneration; const visit = visitEpoch;
    if (!candidate) return;
    const observe = () => {
      if (disposed || nativeCandidate !== candidate || authority !== authorityGeneration || visit !== visitEpoch) return;
      try {
        if (!candidate.facts.remainingMilliseconds) return;
        const remaining = candidate.facts.remainingMilliseconds();
        if (remaining === 0) { factsUnavailable(true); return; }
        candidate.facts.assertReady();
        if (remaining === Infinity) return;
        if (typeof remaining !== 'number' || !Number.isFinite(remaining) || remaining <= 0) throw new Error('native-facts-lifetime-unavailable');
        candidateExpiry = setTimeout(observe, Math.min(Math.ceil(remaining), 2_147_483_647));
      } catch {
        // Expiry changes availability only. Frozen review, signing retries and durable receipts remain owned.
        factsUnavailable();
      }
    };
    observe(); prepareFlags();
  }
  let ownedDraftRestoration: ({ kind: 'saved'; saved: SavedResponseDraft; signed?: true }
    | { kind: 'initialized'; draftKey: DraftKey; initialization: RecoveredDraftInitialization })
    & { assertCurrent: () => void; visit?: number } | undefined;
  let restoredScreenerCheckpoint: Pick<SavedResponseDraft, 'draftKey' | 'draft' | 'actor' | 'response'> | undefined;

  let locale = policy.initialLocale;
  let formTitle = typeof policy.definition.title === 'string' ? policy.definition.title : '';
  let generation = 0;
  let authorityGeneration = 0;
  let visitEpoch = 0;
  let visitMarkerSequence = 0;
  let renderInstance = 0;
  let rendererAdmission = 0;
  let responseId = policy.responseId;
  let disposed = false;
  let cleared = false;
  let clearing: Promise<void> | undefined;
  let unsubscribeController: (() => void) | undefined;
  let runtime: ReturnType<typeof createFrozenHostStateDataSourceRuntime> | undefined;
  let review: ResponseReviewData | undefined;
  let expectedReviewIdentity: string | undefined;
  let reviewState: ResponseReviewState | undefined;
  let reviewValidation: ValidationReport | undefined;
  let publicSnapshot: ResponseActionControllerSnapshot | undefined;
  // Ownership survives retiring candidate evidence after edits. This detached
  // snapshot selects the owned branch only; the cohort requalifies its handle.
  let ownedResponseSeed: FormResponse | undefined;
  const responseData = (data: FormResponse['data'], saved = publicSnapshot?.saved ?? input?.restoredSavedDraft) => {
    if (policy.controller.completion?.kind !== 'task' || !saved?.evidence.taskDraft?.taskPrefill) return data;
    return assembleNativeTaskPrefill(policy.definition, saved, data);
  };
  let deliveryIdentity: string | undefined;
  let pendingDelivery: Promise<void> | undefined;
  const reportSubmitFailure = createSubmitFailureReporter();
  let submitted: { referenceNumber: string; recordKind: 'response' } | undefined;
  let submittedKey: DraftKey | undefined;
  const listeners = new Set<() => void>();
  const reads = new Set<AbortController>();
  const sourceRevisions = new Map<string, { value: string; revision: number }>();
  const engineFactory = policy.createEngine ?? createFormEngine;
  const reportQualification = createNativeQualificationReporter();
  const screener = policy.nativeScreener ? createNativeScreenerCoordinator({ ...policy.nativeScreener, routeContext: policy.nativeScreener.context, onRouteChange: () => emit(), context: () => {
    const parent = policy.nativeScreener!.context(); const expectedAuthority = authorityGeneration;
    const expectedVisit = visitEpoch; const lease = rendererLease; const lifetime = nativeLifetime; const expectedSequence = qualificationSequence;
    return { identity: parent.identity, signal: AbortSignal.any([parent.signal, lifetime.signal, ...(nativeStage ? [nativeStage.signal] : [])]), assertCurrent: () => {
      parent.signal.throwIfAborted(); assertSynchronousGuard(parent.assertCurrent.bind(parent)); lifetime.signal.throwIfAborted();
      if (disposed || cleared || expectedSequence !== qualificationSequence || expectedAuthority !== authorityGeneration || expectedVisit !== visitEpoch
        || lease && (!lease.active || rendererLease !== lease)) throw new Error('native-facts-context-retired');
    } };
  } }) : undefined;
  const native = screener ?? policy.candidateHydration;
  const historicalScreenerCheckpoint = (saved: SavedResponseDraft) => !!restoredScreenerCheckpoint
    && same(saved.draftKey, restoredScreenerCheckpoint.draftKey) && same(saved.draft, restoredScreenerCheckpoint.draft)
    && same(saved.actor, restoredScreenerCheckpoint.actor) && same(saved.response, restoredScreenerCheckpoint.response);
  const qualifySaved = (saved: SavedResponseDraft, assertCurrent: () => void, options?: { readonly allowRefresh?: boolean }) => {
    if (historicalScreenerCheckpoint(saved)) throw new Error('native-restored-screener-save-required');
    return screener ? screener.qualifySaved(saved, assertCurrent, options)
      : policy.candidateHydration!.qualifySaved(saved, { signal: AbortSignal.any([nativeLifetime.signal,
        ...(nativeStage ? [nativeStage.signal] : [])]), assertCurrent });
  };
  const entrySlot = entryScreenerSlots[0];
  if (entryScreenerSlots.length > 1 || entrySlot && (entrySlot.status !== 'ready' || !entrySlot.screener)) throw new Error('native-entry-screener-unavailable');
  const protectedScreenerRoutes = entrySlot ? createProtectedScreenerRoutes({ allowedTargets: entrySlot.allowedTargets,
    protectedTargets: policy.screenerEntryGate!.protectedTargets,
    resolve: target => app.routes.filter(handle => `surface:${handle.routeId}` === target && !handle.pathCollides && !routeHref(handle).refusal),
    accepted: target => !!screener?.routeAllowed(target, entrySlot.screener!.document) }) : undefined;
  const unavailableSources = () => ({ status: 'unavailable' as const, reason: 'native-facts-pending' });
  function retireNative(reason: 'visit-change' | 'renderer-dispose' | 'authority-change' | 'sign-retry-retired' = 'authority-change') {
    if (nativeCandidate || runtime) reportQualification('candidate-lifetime', new Error(reason));
    controller?.retireSignRetry();
    clearCandidateExpiry(); qualificationSequence++; nativeStage?.abort(); nativeStage = undefined;
    nativeLifetime.abort(); nativeLifetime = new AbortController(); native?.retireFacts();
    nativeCandidate = undefined; if (native) { nativeReadiness = 'pending'; fence(); emit(); }
  }
  async function exactFacts(response: FormResponse, expected: SavedResponseDraft | undefined) {
    const candidate = nativeCandidate;
    if (!candidate || !expected || !same(candidate.saved.draft, expected.draft) || !same(candidate.saved.actor, expected.actor)
      || candidate.facts.view.draftId !== expected.draft.id || candidate.facts.view.draftVersion !== expected.draft.version
      || !same(candidate.saved.response, response)
      || candidate.facts.view.candidateHash !== await computeJcsSha256Digest(response)) throw new Error('native-facts-candidate-mismatch');
    candidate.facts.assertReady(); return candidate.facts;
  }
  async function qualifyCommitted(saved: SavedResponseDraft, caller?: { signal: AbortSignal; assertCurrent: () => void }) {
    if (!native) return;
    if (historicalScreenerCheckpoint(saved)) {
      caller?.signal.throwIfAborted(); if (caller) assertSynchronousGuard(caller.assertCurrent);
      if (nativeReadiness !== 'needs-save') { retireNative(); nativeReadiness = 'needs-save'; emit(); }
      return;
    }
    const sequence = ++qualificationSequence; nativeStage?.abort();
    nativeReadiness = 'pending'; nativeCandidate = undefined; fence(); emit();
    const lease = rendererLease; const old = rendererEngine;
    const stage = new AbortController(); nativeStage = stage;
    const timer = setTimeout(() => stage.abort(new Error('native-facts-deadline')), NATIVE_SOURCE_OPERATION_MILLISECONDS);
    const expectedAuthority = authorityGeneration; const expectedVisit = visitEpoch;
    const assertCurrent = () => {
      stage.signal.throwIfAborted(); caller?.signal.throwIfAborted(); caller?.assertCurrent();
      if (disposed || cleared || sequence !== qualificationSequence || expectedAuthority !== authorityGeneration || expectedVisit !== visitEpoch
        || lease && (!lease.active || rendererLease !== lease)) throw new Error('native-facts-context-retired');
    };
    let diagnosticStage: NativeQualificationStage = 'source-qualification';
    try {
      const facts = await abortable(AbortSignal.any([stage.signal, ...(caller ? [caller.signal] : [])]), qualifySaved(saved, assertCurrent, { allowRefresh: true })); assertCurrent();
      diagnosticStage = 'renderer-exchange';
      if (!await installFacts(facts, saved, old, lease, AbortSignal.any([stage.signal, nativeLifetime.signal, ...(caller ? [caller.signal] : [])]), assertCurrent)) {
        nativeReadiness = 'needs-save'; emit(); return;
      }
      nativeCandidate = { saved: cloneJsonValue(saved), facts };
      diagnosticStage = 'source-ready';
      facts.assertReady(); nativeReadiness = 'ready'; observeCandidateLifetime();
      reportQualification(diagnosticStage);
      diagnosticStage = 'review-delivery';
      if (publicSnapshot?.prepared || publicSnapshot?.signed) { await delivery(publicSnapshot); reportQualification(diagnosticStage); }
    } catch (error) { reportQualification(diagnosticStage, error); if (sequence === qualificationSequence && expectedAuthority === authorityGeneration && expectedVisit === visitEpoch && !disposed) nativeReadiness = 'pending'; }
    finally { clearTimeout(timer); emit(); }
  }
  async function installFacts(facts: HydratedEvaluationCandidate, saved: SavedResponseDraft,
    old: typeof rendererEngine, lease: typeof rendererLease, signal: AbortSignal, assertCurrent: () => void): Promise<boolean> {
    if (!old || !lease?.active) return true;
    if (!lease.exchange) throw new Error('native-renderer-exchange-unavailable');
    const replacement = await replaceNativeFormEngine({ currentEngine: old,
      engineOptions: { registryEntries: [...policy.registryEntries], instanceSourceResolver: createEvaluationInstanceResolver(facts) },
      localeDocuments: policy.locales, signal, assertCurrent: facts.assertCurrent, createEngine: engineFactory });
    if (replacement.status !== 'replaced') throw new Error('native-renderer-replacement-unsupported');
    try {
      assertCurrent();
      await abortable(signal, lease.exchange({ expected: old, engine: replacement.engine, adopt: replacement.adopt, signal,
        assertCurrent: () => { assertCurrent(); facts.assertCurrent(); } }));
      assertCurrent(); lease.rebind(replacement.engine);
    } catch (error) { replacement.dispose(); throw error; }
    return same(responseData(replacement.engine.getResponse({ profile: 'off' }).data, saved), saved.response.data);
  }
  let savedFactsRefresh: Promise<void> | undefined;
  let reviewedRefresh: { identity: string; promise: Promise<void> } | undefined;
  async function refreshReviewedFacts(saved: SavedResponseDraft, renewal?: { signal: AbortSignal; assertCurrent: () => void }) {
    if (!native) return;
    // Refresh belongs to this explicit action and exact completed review. It is
    // never started by expiry, rendering, or a background timer.
    const capturedReview = review; const capturedState = reviewState; const previous = nativeCandidate;
    const lease = rendererLease; const old = rendererEngine;
    const authority = authorityGeneration; const visit = visitEpoch; const selectedLocale = locale; const deliveryGeneration = generation;
    if (!input || !capturedReview || !reviewValidation || capturedState?.status !== 'ready' || !previous
      || !sameSavedDraft(previous.saved, saved) || !same(capturedReview.response, saved.response)) throw new Error('native-review-refresh-unready');
    const identity = canonicalize({ saved: savedDraftIdentity(saved), authority, visit, selectedLocale, deliveryGeneration, reviewIdentity: capturedState.contextIdentity, renewScreening: !!renewal })!;
    if (reviewedRefresh) {
      if (reviewedRefresh.identity !== identity) throw new Error('native-review-refresh-conflict');
      return reviewedRefresh.promise;
    }
    const capturedValidation = cloneJsonValue(reviewValidation);
    const sequence = ++qualificationSequence; nativeStage?.abort();
    const stage = new AbortController(); nativeStage = stage;
    const signal = AbortSignal.any([stage.signal, nativeLifetime.signal, ...(renewal ? [renewal.signal] : [])]);
    const checkAuthority = () => {
      signal.throwIfAborted(); renewal?.assertCurrent();
      if (disposed || cleared || authorityGeneration !== authority || visitEpoch !== visit || locale !== selectedLocale
        || sequence !== qualificationSequence || rendererLease !== lease || lease && !lease.active
        || !sameSavedDraft(publicSnapshot?.signed ?? publicSnapshot?.prepared, saved)) throw new Error('native-review-refresh-retired');
      policy.assertOwner(input!.draftKey, saved.actor.id);
    };
    const check = () => {
      checkAuthority();
      if (generation !== deliveryGeneration || review !== capturedReview || reviewState !== capturedState) throw new Error('native-review-refresh-retired');
    };
    check(); nativeReadiness = 'pending'; emit();
    let retired = false;
    const retireFailedRefresh = () => {
      if (retired || sequence !== qualificationSequence || authority !== authorityGeneration || visit !== visitEpoch
        || disposed || nativeReadiness === 'ready') return;
      retired = true;
      nativeCandidate = undefined; nativeReadiness = 'pending'; fence(); emit();
    };
    // Remove old review access before the caller observes an expired renewal.
    signal.addEventListener('abort', retireFailedRefresh, { once: true });
    const timer = setTimeout(() => stage.abort(new Error('native-facts-deadline')), NATIVE_SOURCE_OPERATION_MILLISECONDS);
    const promise = (async () => {
      try {
        if (renewal) { await abortable(signal, screener!.refreshSaved(saved, checkAuthority)); check(); }
        const facts = await abortable(signal, qualifySaved(saved, checkAuthority, { allowRefresh: false })); check(); facts.assertReady();
        const outputs = await isolated(saved.response, selectedLocale, engine => ({
          fields: captureFields(engine, saved.response), validationReport: engine.getValidationReport({ profile: 'on-submit' }),
        }), saved, facts) as { fields: ResponseReviewData['presentation']['fields']; validationReport: ValidationReport };
        check();
        const unchanged = same(outputs.fields, capturedReview.presentation.fields) && same(validationMeaning(outputs.validationReport), validationMeaning(capturedValidation));
        if (!await installFacts(facts, saved, old, lease, signal, check)) throw new Error('native-isolated-candidate-changed');
        check(); facts.assertReady();
        nativeCandidate = { saved: cloneJsonValue(saved), facts }; nativeReadiness = 'ready'; observeCandidateLifetime();
        if (!unchanged) {
          await delivery(publicSnapshot!);
          throw new Error('native-review-renewed-assent-required');
        }
        // The full primary Response, captured public review and validation gates
        // remain exact. Source proof provenance renews under separate guards.
        emit();
      } catch (error) {
        retireFailedRefresh();
        throw error;
      } finally {
        clearTimeout(timer);
        signal.removeEventListener('abort', retireFailedRefresh);
      }
    })();
    reviewedRefresh = { identity, promise };
    try { await promise; } finally { if (reviewedRefresh?.promise === promise) reviewedRefresh = undefined; }
  }
  let signedChecksRenewal: { identity: string; promise: Promise<void> } | undefined;
  async function renewSignedChecks() {
    const saved = publicSnapshot?.signed;
    const authority = authorityGeneration; const visit = visitEpoch; const selectedLocale = locale;
    const lease = rendererLease; const lifetime = nativeLifetime;
    const sourceAuthority = policy.nativeScreener?.context();
    if (!screener || !policy.nativeScreener?.retention.refresh || !saved || !input
      || !['signed', 'refused', 'failed'].includes(publicSnapshot!.phase)) throw new Error('native-signed-checks-unavailable');
    const identity = canonicalize({ saved, authority, visit, selectedLocale })!;
    const check = () => {
      lifetime.signal.throwIfAborted(); sourceAuthority!.signal.throwIfAborted();
      assertSynchronousGuard(sourceAuthority!.assertCurrent.bind(sourceAuthority));
      if (disposed || cleared || authorityGeneration !== authority || visitEpoch !== visit || locale !== selectedLocale
        || rendererLease !== lease || lease && !lease.active || !same(publicSnapshot?.signed, saved)
        || !['signed', 'refused', 'failed'].includes(publicSnapshot!.phase)) throw new Error('native-signed-checks-retired');
      ownedDraftRestoration?.assertCurrent();
      policy.assertOwner(saved.draftKey, saved.actor.id);
      assertRestoredSignedResponseEvidence({ draftKey: saved.draftKey }, saved, policy.signingContext(selectedLocale));
      if (rendererEngine && !same(responseData(rendererEngine.getResponse({ profile: 'off' }).data, saved), saved.response.data))
        throw new Error('native-signed-checks-candidate-changed');
    };
    check();
    if (signedChecksRenewal) {
      if (signedChecksRenewal.identity !== identity) throw new Error('native-signed-checks-conflict');
      return signedChecksRenewal.promise;
    }
    const stage = new AbortController();
    const signal = AbortSignal.any([stage.signal, lifetime.signal, sourceAuthority!.signal]);
    const timer = setTimeout(() => stage.abort(new Error('native-facts-deadline')), NATIVE_SOURCE_OPERATION_MILLISECONDS);
    const assertCurrent = () => { signal.throwIfAborted(); check(); };
    const promise = (async () => {
      try {
        // A completed review retains its assent only when the full current
        // findings remain identical. Fresh restore builds its first review.
        if (reviewState?.status === 'ready' && review && reviewValidation && nativeCandidate) {
          await abortable(signal, refreshReviewedFacts(saved, { signal, assertCurrent })); assertCurrent();
        } else {
          clearCandidateExpiry(); nativeCandidate = undefined; nativeReadiness = 'pending'; fence(); emit();
          await abortable(signal, screener.refreshSaved(saved, assertCurrent)); assertCurrent();
          await qualifyCommitted(saved, { signal, assertCurrent }); assertCurrent();
        }
        if (!nativeCandidate || nativeReadiness !== 'ready' || !sameSavedDraft(nativeCandidate.saved, saved) || !runtime)
          throw new Error('native-signed-checks-unready');
        nativeCandidate.facts.assertReady();
      } finally { clearTimeout(timer); }
    })();
    signedChecksRenewal = { identity, promise };
    try { await promise; } finally { if (signedChecksRenewal?.promise === promise) signedChecksRenewal = undefined; }
  }
  const applicantStatusSlot = Object.freeze({
    moduleId: policy.applicantStatusSlot?.moduleId ?? 'x-case-file-review',
    slotId: policy.applicantStatusSlot?.slotId ?? 'applicant-case-status',
    sourceRef: policy.applicantStatusSlot?.sourceRef ?? 'host:qualified-applicant-status',
  });
  let applicantStatus: Readonly<Record<string, unknown>> | undefined;
  let activeStatusReader: StatusReader | undefined = policy.statusReader;
  let statusReadKey: string | undefined;
  let statusReadAbort: AbortController | undefined;
  function updateApplicantStatusRevision(value: Readonly<Record<string, unknown>>) {
    for (const catalog of catalogs) {
      const descriptor = resolveDataSourceDescriptor([catalog], { catalogRef: catalog.catalogRef, sourceRef: applicantStatusSlot.sourceRef });
      if (!descriptor) continue;
      const key = JSON.stringify([descriptor.catalogRef, descriptor.sourceRef]);
      const serialized = canonicalize(value)!;
      const previous = sourceRevisions.get(key);
      if (previous?.value !== serialized) sourceRevisions.set(key, { value: serialized, revision: (previous?.revision ?? 0) + 1 });
    }
  }
  if (policy.applicantStatus) {
    applicantStatus = cloneJsonValue(policy.applicantStatus);
    freezeMetadata(applicantStatus);
    updateApplicantStatusRevision(applicantStatus);
  }
  function syncApplicantStatus(reader?: StatusReader) {
    if (reader) activeStatusReader = Object.freeze({ readStatus: reader.readStatus.bind(reader) });
    if (disposed || cleared) return;
    if (policy.applicantStatus !== undefined) {
      const next = policy.applicantStatus ? cloneJsonValue(policy.applicantStatus) : undefined;
      if (next) { freezeMetadata(next); updateApplicantStatusRevision(next); }
      if (!same(applicantStatus, next)) { applicantStatus = next; emit(); }
      return;
    }
    const currentApp = application;
    const selectedReader = activeStatusReader;
    if (!currentApp?.caseLedgerId || !selectedReader) {
      statusReadAbort?.abort(); statusReadAbort = undefined; statusReadKey = undefined;
      if (applicantStatus !== undefined) { applicantStatus = undefined; emit(); }
      return;
    }
    const key = canonicalize({
      caseLedgerId: currentApp.caseLedgerId,
      caseReference: currentApp.caseReference,
      status: currentApp.status,
      locale,
    })!;
    if (statusReadKey === key && (applicantStatus !== undefined || statusReadAbort !== undefined)) return;
    statusReadAbort?.abort();
    const abort = new AbortController();
    statusReadAbort = abort;
    statusReadKey = key;
    void Promise.resolve(selectedReader.readStatus({ resourceRef: currentApp.caseLedgerId }))
      .then(resource => {
        if (abort.signal.aborted || disposed || cleared || statusReadKey !== key || application?.caseLedgerId !== currentApp.caseLedgerId) return;
        statusReadAbort = undefined;
        if (!resource) {
          if (applicantStatus !== undefined) { applicantStatus = undefined; emit(); }
          return;
        }
        const next = toQualifiedApplicantStatus(resource, currentApp, locale);
        freezeMetadata(next);
        updateApplicantStatusRevision(next);
        if (!same(applicantStatus, next)) {
          applicantStatus = next;
          emit();
        }
      })
      .catch(() => {
        if (abort.signal.aborted || disposed || cleared || statusReadKey !== key || application?.caseLedgerId !== currentApp.caseLedgerId) return;
        statusReadAbort = undefined; statusReadKey = undefined;
        if (applicantStatus !== undefined) { applicantStatus = undefined; emit(); }
      });
  }
  const applicationStatus = (): Pick<ResponseActionControllerSnapshot, 'application' | 'applicationLookup'> => ({
    ...(application ? { application } : {}), ...(applicationLookup ? { applicationLookup } : {}) });
  const applicantStatusSnapshot = (): { applicantStatus?: Readonly<Record<string, unknown>> } =>
    applicantStatus ? { applicantStatus } : {};
  function requiresLanguageSave() {
    const saveRole = publicSnapshot?.owned ? policy.controller.roles.saveOwned : policy.controller.roles.saveInitial;
    return native || !!saveRole && policy.controller.applicationLifecycle?.capabilities.persistentSaving !== false;
  }
  function signingLanguageRequired(): 'choose' | 'save' | undefined {
    if (cleared || submitted || publicSnapshot?.signed || publicSnapshot?.confirmation) return;
    const response = publicSnapshot?.saved?.response ?? input?.restoredSavedDraft?.response ?? ownedResponseSeed;
    if (!response || response.authoredSignatures?.length) return;
    const requiresSave = requiresLanguageSave();
    if (!locale) return requiresSave ? 'save' : 'choose';
    const pin = response.displayedLocale;
    if (requiresSave && (!pin || pin.locale.toLowerCase() !== locale.toLowerCase())) return 'save';
  }
  function assertSigningLanguageReady() {
    if (signingLanguageRequired()) throw new Error('native-signing-language-save-required');
  }
  const signingLanguageStatus = (): { signingLanguageRequired?: 'choose' | 'save' } => {
    const required = policy.controller.roles.prepare && signingLanguageRequired();
    return required ? { signingLanguageRequired: required } : {};
  };
  const checkpointStatus = (): { checkpointState?: 'unsaved' | 'saving' | 'saved' | 'failed' } => policy.controller.applicationLifecycle ? { checkpointState } : {};
  const nativeStatus = (): { nativeReadiness?: 'pending' | 'ready' | 'needs-save' | 'expired' } => native ? { nativeReadiness } : {};
  let hostSnapshot = { ...signingLanguageStatus(), ...checkpointStatus(), ...applicationStatus(), ...applicantStatusSnapshot(), ...nativeStatus(), generation, sessionGeneration: authorityGeneration, locale, formTitle, cleared, editableSessionActive: !!rendererEngine && rendererLease?.active === true && !disposed && !cleared, controller: publicSnapshot, runtime, submitted };
  const emit = () => { prepareFlags(); hostSnapshot = Object.freeze({ ...signingLanguageStatus(), ...checkpointStatus(), ...applicationStatus(), ...applicantStatusSnapshot(), ...nativeStatus(), generation, sessionGeneration: authorityGeneration, locale, formTitle, cleared, editableSessionActive: !!rendererEngine && rendererLease?.active === true && !disposed && !cleared, controller: publicSnapshot, runtime, submitted }); for (const listener of listeners) listener(); };
  function fence() {
    generation++; runtime = undefined; review = undefined; expectedReviewIdentity = undefined; reviewState = undefined; reviewValidation = undefined;
    for (const read of reads) read.abort();
    reads.clear();
  }
  function current(expected: number) { if (disposed || generation !== expected) throw new Error('native-context-obsolete'); }
  function stop(reason: Parameters<NativePackageSigningHostPolicy['invalidateAuthority']>[0]) {
    if (reason === 'clear' || reason === 'dispose') { statusReadAbort?.abort(); statusReadAbort = undefined; statusReadKey = undefined; applicantStatus = undefined; ownedDraftRestoration = undefined; application = undefined; applicationLookup = undefined; ownedResponseSeed = undefined; submitted = undefined; restoredScreenerCheckpoint = undefined; if (input) input = { ...input, restoredSavedDraft: undefined }; }
    if ((reason === 'edit' || reason === 'locale') && ownedDraftRestoration) ownedDraftRestoration.visit = undefined;
    retireNative();
    rendererEngine?.setInstanceValue(policy.readiness.instance, policy.readiness.readyPath, false);
    authorityGeneration++; deliveryIdentity = undefined; fence(); controller?.invalidate(); policy.invalidateAuthority(reason, input ? cloneJsonValue(input.draftKey) : submittedKey ? cloneJsonValue(submittedKey) : undefined);
  }
  async function isolated(response: FormResponse, activeLocale: string, run: (engine: IFormEngine) => unknown, saved?: SavedResponseDraft, qualifiedFacts?: HydratedEvaluationCandidate) {
    const facts = native ? qualifiedFacts ?? await exactFacts(response, saved) : undefined;
    if (qualifiedFacts && (!saved || qualifiedFacts.view.draftId !== saved.draft.id
      || qualifiedFacts.view.draftVersion !== saved.draft.version || !same(response, saved.response)
      || qualifiedFacts.view.candidateHash !== await computeJcsSha256Digest(response))) throw new Error('native-gate-candidate-mismatch');
    facts?.assertReady();
    const expected = authorityGeneration; const visit = visitEpoch; const lifetime = nativeLifetime;
    const stage = new AbortController(); const timer = setTimeout(() => stage.abort(new Error('native-isolated-deadline')), 10_000);
    const signal = AbortSignal.any([stage.signal, lifetime.signal]);
    const check = () => { signal.throwIfAborted(); facts?.assertCurrent(); if (disposed || expected !== authorityGeneration || visit !== visitEpoch) throw new Error('native-isolated-retired'); };
    const engine = engineFactory(policy.definition, { registryEntries: [...policy.registryEntries], runtimeContext: { locale: activeLocale },
      savedResponseData: response.data as Parameters<IFormEngine['loadResponseData']>[0],
      ...(native ? { instanceSourceResolver: facts ? createEvaluationInstanceResolver(facts) : unavailableSources } : {}) });
    try {
      for (const document of policy.locales) engine.loadLocale(document);
      engine.setLocale(activeLocale);
      await abortable(signal, engine.waitForInstanceSources()); check();
      await abortable(signal, engine.waitForRemoteOptions()); check();
      if (native && !same(responseData(engine.getResponse({ profile: 'off' }).data, saved ?? publicSnapshot?.signed ?? publicSnapshot?.prepared ?? publicSnapshot?.saved ?? input?.restoredSavedDraft), response.data)) throw new Error('native-isolated-candidate-changed');
      return await run(engine);
    } finally { clearTimeout(timer); engine.dispose(); }
  }
  function frozenValidationReport(engine: IFormEngine, response: FormResponse, profile: ValidationProfile, saved?: SavedResponseDraft) {
    const snapshot = engine.getResponseSnapshot({ profile: 'off' }, profile);
    if (!same(responseData(snapshot.response.data, saved), response.data)) throw new Error('native-isolated-candidate-changed');
    return snapshot.validationReport;
  }
  async function delivery(snapshot: ResponseActionControllerSnapshot) {
    const selected = snapshot.signed ?? snapshot.prepared;
    if (!selected || !input) return;
    fence(); const expected = generation;
    const phase = snapshot.signed ? 'before-submit' : 'before-sign';
    const capturedOutputs = await isolated(selected.response, locale, engine => ({ fields: captureFields(engine, selected.response),
      validationReport: engine.getValidationReport({ profile: 'on-submit' }) }), selected) as { fields: ResponseReviewData['presentation']['fields']; validationReport: ValidationReport };
    const fields = capturedOutputs.fields;
    current(expected); policy.assertOwner(input.draftKey, selected.actor.id);
    if (await policy.reviewResponseDigest(selected.response) !== selected.draft.responseHash) throw new Error('native-review-digest-profile-mismatch');
    const captured: ResponseReviewData = cloneJsonValue({ definition: policy.definition, response: selected.response,
      presentation: { responseHash: selected.draft.responseHash, definitionUrl: selected.response.definitionUrl,
        definitionVersion: selected.response.definitionVersion, locale, actorRef: selected.actor.id,
        draft: { id: selected.draft.id, version: selected.draft.version }, phase, fields } });
    const identity = await responseReviewHash(captured); current(expected);
    review = captured; reviewValidation = cloneJsonValue(capturedOutputs.validationReport); expectedReviewIdentity = identity;
    reviewState = { status: 'pending', responseHash: selected.draft.responseHash, actorRef: selected.actor.id,
      draft: { id: selected.draft.id, version: selected.draft.version }, locale, phase };
    rebuildRuntime(snapshot, expected); emit();
  }
  function rebuildRuntime(snapshot: ResponseActionControllerSnapshot, expected: number) {
    const selected = snapshot.signed ?? snapshot.prepared;
    if (!selected || !review || !reviewState || !expectedReviewIdentity || !input) return;
    const values: Record<string, unknown> = { content: selected.content, response: selected.response,
      draft: selected.draft, actor: selected.actor, signingResult: snapshot.signed
        ? { state: 'signed', response: selected.response, draft: { id: selected.draft.id, version: selected.draft.version }, verification: snapshot.signed.verification }
        : { state: 'unsigned' }, actionLabels: policy.actionLabels(locale),
      review: { contextIdentity: expectedReviewIdentity, state: reviewState },
      definition: review.definition, presentation: review.presentation };
    const frozenEntries = entries.map(entry => {
      if (!Object.hasOwn(values, entry.name)) throw new Error('native-source-name-unsupported');
      const key = JSON.stringify([entry.descriptor.catalogRef, entry.descriptor.sourceRef]);
      const value = canonicalize(values[entry.name])!; const previous = sourceRevisions.get(key);
      if (previous?.value !== value) sourceRevisions.set(key, { value, revision: (previous?.revision ?? 0) + 1 });
      return { descriptor: entry.descriptor, value: values[entry.name] };
    });
    runtime = createFrozenHostStateDataSourceRuntime({ entries: frozenEntries, generation: expected, recordId: selected.draft.id, revision: selected.draft.version,
    assertCurrent: () => { current(expected); policy.assertOwner(input!.draftKey, selected.actor.id); }, validatePayload: policy.validatePayload });
  }
  function start(restoredResponse?: FormResponse, assertRestorationCurrent?: () => void) {
    if (!input) throw new Error('native-runtime-not-attached');
    if (restoredResponse) { ownedResponseSeed = cloneJsonValue(restoredResponse); freezeMetadata(ownedResponseSeed); }
    unsubscribeController?.();
    const expected = authorityGeneration;
    controller = createResponseActionController({ ...policy.controller, ...(assertRestorationCurrent ? { hashResponse: async response => {
      const hash = await policy.controller.hashResponse(response); assertRestorationCurrent(); return hash;
    } } : {}), ...(native ? { afterCommittedDraft: qualifyCommitted, reconcileSignRetries: true } : {}), restoredApplication: application, restoredApplicationLookup: applicationLookup, restoredResponse: ownedResponseSeed,
      context: { definition: policy.definition, draftKey: input.draftKey, publication: policy.publication,
        responseId: responseId!, generation: String(expected) }, signingContext: () => {
        assertSigningLanguageReady();
        return policy.signingContext(locale);
      },
      validateFrozenResponse: async (response, validationTuple) => {
        const selected = publicSnapshot?.signed ?? publicSnapshot?.prepared;
        if (native && selected && same(response, selected.response) && (reviewedRefresh || nativeCandidate?.facts.refreshRequired?.())) await refreshReviewedFacts(selected);
        const result = await isolated(response, locale, engine => {
          return { response, validationTuple, validationReport: frozenValidationReport(engine, response, validationTuple.profile, publicSnapshot?.signed ?? publicSnapshot?.prepared) };
        }, publicSnapshot?.signed ?? publicSnapshot?.prepared);
        if (disposed || authorityGeneration !== expected) throw new Error('native-context-obsolete');
        return result as Awaited<ReturnType<ResponseActionControllerConfig['validateFrozenResponse']>>;
      },
      captureSubmitOptions: async signed => {
        if (!native) return {};
        const facts = await exactFacts(signed.response, signed);
        return facts.nativeCurrentCheck ? { nativeCurrentCheck: cloneJsonValue(facts.nativeCurrentCheck) } : {};
      },
      buildHandoff: async response => {
        const report = await isolated(response, locale, engine => frozenValidationReport(engine, response, 'on-submit', publicSnapshot?.signed), publicSnapshot?.signed) as ValidationReport;
        if (disposed || authorityGeneration !== expected || !report.valid || report.definitionUrl !== response.definitionUrl
          || report.definitionVersion !== response.definitionVersion) throw new Error('native-handoff-validation-refused');
        if (!policy.buildHandoff) throw new Error('Intake handoff builder is unavailable');
        return policy.buildHandoff(response, report, cloneJsonValue({ draftKey: input!.draftKey, claim: input!.claim }));
      },
      reviewReady: (context, stage) => {
        if (!review || !reviewState || reviewState.status !== 'ready' || reviewState.contextIdentity !== expectedReviewIdentity
          || !same(context.response, review.response) || !same(context.draft, { ...review.presentation.draft, responseHash: review.presentation.responseHash })
          || context.actor.id !== review.presentation.actorRef || context.locale !== locale
          || reviewState.phase !== (stage === 'signed' ? 'before-submit' : 'before-sign')) return false;
        if (native) { try { nativeCandidate?.facts.assertReady(); if (!nativeCandidate || !same(nativeCandidate.saved.response, context.response) || nativeReadiness !== 'ready') return false; } catch { return false; } }
      policy.assertOwner(input!.draftKey, context.actor.id); return true;
      },
    });
    publicSnapshot = controller.getSnapshot();
    rendererEngine?.setInstanceValue(policy.readiness.instance, policy.readiness.ownedPath, publicSnapshot.owned);
    unsubscribeController = controller.subscribe(() => {
      publicSnapshot = controller!.getSnapshot();
      if (ownedDraftRestoration?.kind === 'initialized' && publicSnapshot.saved) {
        const access = ownedDraftRestoration, saved = publicSnapshot.saved;
        if (same(access.draftKey, saved.draftKey) && access.initialization.draftId === saved.draft.id
          && access.initialization.subjectRef === saved.actor.id
          && access.initialization.formVersionId === saved.evidence.form_version_id) {
          ownedDraftRestoration = { kind: 'saved', saved: cloneJsonValue(saved), assertCurrent: access.assertCurrent, visit: access.visit };
          freezeMetadata(ownedDraftRestoration.saved);
        } else ownedDraftRestoration = undefined;
      }
      if (ownedDraftRestoration?.kind === 'saved' && publicSnapshot.saved && !sameSavedDraft(ownedDraftRestoration.saved, publicSnapshot.saved)) {
        const previous = ownedDraftRestoration.saved, saved = publicSnapshot.saved;
        if (same(previous.draftKey, saved.draftKey) && previous.draft.id === saved.draft.id && previous.actor.id === saved.actor.id
          && previous.response.id === saved.response.id && previous.evidence.form_version_id === saved.evidence.form_version_id) {
          ownedDraftRestoration.saved = cloneJsonValue(saved); freezeMetadata(ownedDraftRestoration.saved);
        } else ownedDraftRestoration = undefined;
      }
      application = publicSnapshot.application; applicationLookup = publicSnapshot.applicationLookup; applicationFlags(); syncApplicantStatus();
      if (['saveInitial', 'saveOwned'].includes(publicSnapshot.phase) || publicSnapshot.phase === 'startApplication' && !publicSnapshot.owned) {
        pendingCheckpoint = true; checkpointState = 'saving';
      } else if (pendingCheckpoint) {
        if (publicSnapshot.saved && ['saved', 'startApplication'].includes(publicSnapshot.phase)) { checkpointState = 'saved'; pendingCheckpoint = false; }
        else if (['failed', 'refused'].includes(publicSnapshot.phase)) { checkpointState = 'failed'; pendingCheckpoint = false; }
      }
      if (publicSnapshot.phase === 'prepared') checkpointState = 'saved';
      if (authorityGeneration === expected && publicSnapshot.saved) {
        ownedResponseSeed = cloneJsonValue(publicSnapshot.saved.response); freezeMetadata(ownedResponseSeed);
        if (input) input = { ...input, restoredSavedDraft: cloneJsonValue(publicSnapshot.saved) };
      }
      rendererEngine?.setInstanceValue(policy.readiness.instance, policy.readiness.ownedPath, publicSnapshot.owned);
      const selected = publicSnapshot.signed ?? publicSnapshot.prepared;
      const identity = selected ? canonicalize({ selected, locale, signed: !!publicSnapshot.signed }) : undefined;
      if (!native && selected && identity !== deliveryIdentity) {
        deliveryIdentity = identity;
        const producing = generation + 1;
        pendingDelivery = delivery(publicSnapshot);
        void pendingDelivery.catch(() => { if (generation === producing) { runtime = undefined; reviewState = undefined; emit(); } });
      }
      emit();
    });
  }
  const reviewOptions: ResponseReviewOptions = {
    canonicalResponseHandoffBytes: policy.canonicalResponseHandoffBytes,
    onReviewState(state) {
      if (!review || !same({ ...state, status: 'pending', contextIdentity: undefined },
        { ...reviewState, status: 'pending', contextIdentity: undefined }) || (state.status === 'ready' && state.contextIdentity !== expectedReviewIdentity)) return;
      if (same(state, reviewState)) return;
      reviewState = cloneJsonValue(state); rebuildRuntime(publicSnapshot!, generation); emit();
    },
    async readAttachment(request, options) {
      request = cloneJsonValue(request); freezeMetadata(request);
      const expected = generation;
      const expectedVisit = visitEpoch;
      if (!input || !review || !same(request.definition, review.definition) || !same(request.response, review.response)
        || !same(request.presentation, review.presentation) || !same(atPath(review.response.data, request.path), request.descriptor)
        || !policy.attachmentStore.read) throw new Error('native-attachment-context-refused');
      current(expected); policy.assertOwner(input.draftKey, review.presentation.actorRef);
      const abort = new AbortController(); const cancel = () => abort.abort(); options.signal.addEventListener('abort', cancel, { once: true });
      if (options.signal.aborted) abort.abort(); reads.add(abort);
      try {
        const bytes = await policy.attachmentStore.read(request.descriptor, { signal: abort.signal, fieldPath: request.path });
        current(expected); if (visitEpoch !== expectedVisit) throw new Error('native-visit-retired'); policy.assertOwner(input.draftKey, request.presentation.actorRef);
        if (!review || !same(request.definition, review.definition) || !same(request.response, review.response)
          || !same(request.presentation, review.presentation) || !same(atPath(review.response.data, request.path), request.descriptor)) throw new Error('native-attachment-context-refused');
        if (abort.signal.aborted) throw new Error('native-attachment-aborted'); return bytes;
      } finally { reads.delete(abort); options.signal.removeEventListener('abort', cancel); }
    },
  };
  async function selectLocale(value: string) {
    if (submitted || publicSnapshot?.signed || publicSnapshot?.confirmation) throw new Error('native-locale-frozen');
    const matches = policy.locales.filter(document => document.locale.toLowerCase() === value.toLowerCase()
      && document.target.kind === 'definition' && targetDefinitionMatches(document.target, policy.definition));
    const selected = matches.length === 1 ? matches[0] : undefined;
    if (disposed || cleared || !input || !selected || !rendererEngine || !rendererLease?.active) throw new Error('native-locale-unavailable');
    value = selected.locale;
    checkpointState = 'unsaved';
    const saved = publicSnapshot?.saved;
    const restoreForPrepare = saved && !requiresLanguageSave();
    // Qualify the retained handle before publishing the locale that replaces its renderer visit.
    if (restoreForPrepare) { unsubscribeController?.(); unsubscribeController = undefined; }
    stop('locale'); locale = value;
    const expected = authorityGeneration; const visit = visitEpoch; const lease = rendererLease;
    let restoring = !!restoreForPrepare;
    const assertRestorationCurrent = () => {
      if (restoring && (disposed || cleared || authorityGeneration !== expected || visitEpoch !== visit
        || rendererLease !== lease || lease && !lease.active)) throw new Error('native-locale-retired');
    };
    if (!restoreForPrepare) rendererEngine?.setLocale(value);
    start(saved?.response, restoreForPrepare ? assertRestorationCurrent : undefined);
    if (restoreForPrepare) {
      const target = controller!;
      try {
        await target.restoreSavedDraft(saved);
        if (disposed || cleared || authorityGeneration !== expected
          || controller !== target || !sameSavedDraft(publicSnapshot?.saved, saved)) throw new Error('native-locale-retired');
      } finally { restoring = false; }
      rendererEngine?.setLocale(value);
    }
    syncApplicantStatus();
    rendererEngine?.setInstanceValue(policy.readiness.instance, policy.readiness.readyPath, true); emit();
  }
  const widgetModules = registerModules(reviewOptions); freezeMetadata(widgetModules);
  function canRestoreOwnedForm(route: typeof app.routes[number]): boolean {
    const access = ownedDraftRestoration;
    if (!access || !ownedDraftFormRoutes.has(route)) return false;
    try {
      access.assertCurrent();
      if (access.kind === 'initialized') {
        const identity = access.initialization;
        if (identity.formVersionId !== policy.publication.formVersionId || identity.draftVersion !== 1
          || !identity.isInitializationOnly || identity.response !== undefined
          || input && !same(input.draftKey, access.draftKey)) throw new Error('native-initialization-restoration-changed');
        policy.assertOwner(access.draftKey, identity.subjectRef);
        return access.visit === undefined || access.visit === visitEpoch;
      }
      const saved = publicSnapshot?.saved ?? access.saved;
      if (!same(saved.draftKey, access.saved.draftKey) || saved.draft.id !== access.saved.draft.id
        || saved.actor.id !== access.saved.actor.id || saved.response.id !== access.saved.response.id
        || saved.evidence.form_version_id !== access.saved.evidence.form_version_id) throw new Error('native-owned-restoration-changed');
      policy.assertOwner(saved.draftKey, saved.actor.id);
      return access.visit === undefined || access.visit === visitEpoch;
    } catch { return false; }
  }
  function restoreOwnedInitializationAccess(draftKey: DraftKey, initialization: RecoveredDraftInitialization, assertCurrent: () => void): void {
    assertSynchronousGuard(assertCurrent);
    if (disposed || cleared || controller || input || submitted || !initialization.draftId?.trim()
      || initialization.draftVersion !== 1 || !initialization.isInitializationOnly || initialization.response !== undefined
      || initialization.formVersionId !== policy.publication.formVersionId
      || draftKey.formUrl !== policy.definition.url || draftKey.formVersion !== policy.definition.version
      || draftKey.subjectRef !== undefined && draftKey.subjectRef !== initialization.subjectRef) throw new Error('native-initialization-restoration-refused');
    const key = cloneJsonValue(draftKey), identity = cloneJsonValue(initialization);
    freezeMetadata(key); freezeMetadata(identity);
    const sourceAuthority = policy.nativeScreener?.context();
    const current = () => {
      assertSynchronousGuard(assertCurrent); sourceAuthority?.signal.throwIfAborted();
      if (sourceAuthority) assertSynchronousGuard(sourceAuthority.assertCurrent.bind(sourceAuthority));
      if (disposed || cleared) throw new Error('native-initialization-restoration-retired');
      policy.assertOwner(key, identity.subjectRef);
    };
    current();
    ownedDraftRestoration = { kind: 'initialized', draftKey: key, initialization: identity, assertCurrent: current };
    emit();
  }

  async function restoreOwnedAccess(value: SavedResponseDraft, assertCurrent: () => void, signed?: SignedResponseSigning): Promise<void> {
    assertSynchronousGuard(assertCurrent);
    if (disposed || cleared || controller || input || submitted || !value.response.id
      || (signed ? !value.response.authoredSignatures?.length : value.response.authoredSignatures?.length || value.response.extensions?.['x-formspec-signing-content']))
      throw new Error('native-owned-restoration-refused');
    const saved = cloneJsonValue(value); freezeMetadata(saved);
    const sourceAuthority = policy.nativeScreener?.context();
    const check = () => {
      assertSynchronousGuard(assertCurrent);
      sourceAuthority?.signal.throwIfAborted();
      if (sourceAuthority) assertSynchronousGuard(sourceAuthority.assertCurrent.bind(sourceAuthority));
      if (disposed || cleared || controller || input || submitted) throw new Error('native-owned-restoration-retired');
      policy.assertOwner(saved.draftKey, saved.actor.id);
    };
    check();
    await assertSavedResponseDraftEvidence({ context: { definition: policy.definition, draftKey: saved.draftKey,
      publication: policy.publication, responseId: saved.response.id!, generation: String(authorityGeneration) },
      validateResponse: policy.controller.validateResponse, hashResponse: policy.controller.hashResponse }, saved, saved.response, saved.draftKey.subjectRef ?? saved.actor.id);
    check();
    if (signed) {
      const captured = saved as SignedResponseSigning;
      assertRestoredSignedResponseEvidence({ draftKey: saved.draftKey }, captured, policy.signingContext(captured.content.locale));
      check();
    }
    ownedDraftRestoration = { kind: 'saved', saved, ...(signed ? { signed: true as const } : {}), assertCurrent: () => {
      assertSynchronousGuard(assertCurrent);
      sourceAuthority?.signal.throwIfAborted();
      if (sourceAuthority) assertSynchronousGuard(sourceAuthority.assertCurrent.bind(sourceAuthority));
      if (disposed || cleared) throw new Error('native-owned-restoration-retired');
      policy.assertOwner(saved.draftKey, saved.actor.id);
    } };
    emit();
  }
  return {
    bundle, definition: policy.definition, restoreOwnedInitializationAccess,
    ...(screener && policy.nativeScreener?.retention.refresh ? { renewSignedChecks } : {}),
    restoreOwnedDraftAccess: (value: SavedResponseDraft, assertCurrent: () => void, mode?: 'signed') =>
      restoreOwnedAccess(value, assertCurrent, mode === 'signed' ? value as SignedResponseSigning : undefined),
    ...(native ? { ...(screener ? { screenerCompletion: screener.completionPolicy } : {}), instanceSourceResolver: unavailableSources, retireCandidateAuthority: () => { ownedDraftRestoration = undefined; screener?.retireAuthority(); retireNative(); },
      prePrepareCandidate: async (candidate: Readonly<{ saved: SavedResponseDraft; response: FormResponse; assertCurrent: () => void }>) => {
        const facts = nativeCandidate; const authority = authorityGeneration; const visit = visitEpoch; const lease = rendererLease;
        const check = () => {
          candidate.assertCurrent();
          if (!facts || disposed || cleared || authorityGeneration !== authority || visitEpoch !== visit || rendererLease !== lease
            || lease && !lease.active || nativeCandidate !== facts || !sameSavedDraft(publicSnapshot?.saved, candidate.saved)
            || !sameSavedDraft(facts.saved, candidate.saved) || !rendererEngine || !same(responseData(rendererEngine.getResponse({ profile: 'off' }).data, candidate.saved), candidate.saved.response.data)
            || candidate.response.id !== candidate.saved.response.id || candidate.response.definitionUrl !== candidate.saved.response.definitionUrl
            || candidate.response.definitionVersion !== candidate.saved.response.definitionVersion || !same(candidate.response.data, candidate.saved.response.data)
            || !same(candidate.response.displayedLocale, candidate.saved.response.displayedLocale)) throw new Error('native-prepare-candidate-mismatch');
          policy.assertOwner(candidate.saved.draftKey, candidate.saved.actor.id);
          if (!currentPrepareFacts()) { if (prepareCandidateCurrent()) factsUnavailable(); throw new Error('native-facts-pending-save-required'); }
          facts.facts.assertReady();
        };
        check(); return Object.freeze({ assertCurrent: check });
      },
      preSignCandidate: async (input: Readonly<{ saved: SavedResponseDraft; operationId: string; assertCurrent: () => void }>) => {
        if (historicalScreenerCheckpoint(input.saved)) {
          await qualifyCommitted(input.saved, { signal: nativeLifetime.signal, assertCurrent: input.assertCurrent });
          throw new Error('native-restored-screener-save-required');
        }
        qualificationSequence++; nativeStage?.abort(); nativeStage = new AbortController();
        nativeReadiness = 'pending'; nativeCandidate = undefined;
        const facts = await qualifySaved(input.saved, input.assertCurrent, { allowRefresh: false });
        facts.assertReady();
        await isolated(input.saved.response, locale, () => undefined, input.saved, facts);
        facts.assertReady();
        return Object.freeze({ assertCurrent: facts.assertCurrent });
      },
      qualifyCurrentVisit: async () => { const saved = publicSnapshot?.saved; if (saved) await qualifyCommitted(saved); },
    } : {}), moduleId: policy.moduleId, ...(policy.applicantStatusSlot ? { applicantStatusSlot } : {}), widgetModules, ...(staticAssetResolver ? { staticAssetResolver } : {}),
    ...((activeStatusReader || policy.applicantStatus !== undefined || policy.controller.applicationLifecycle) ? { syncApplicantStatus } : {}),
    ...(Object.keys(policy.controller.roles).length > 0 ? {
      actionRoles: Object.freeze({
        ...(policy.controller.roles.saveInitial ? { saveInitial: policy.controller.roles.saveInitial.actionRef } : {}),
        ...(policy.controller.roles.saveOwned ? { saveOwned: policy.controller.roles.saveOwned.actionRef } : {}),
        ...(policy.controller.roles.prepare ? { prepare: policy.controller.roles.prepare.actionRef } : {}),
        ...(policy.controller.roles.sign ? { sign: policy.controller.roles.sign.actionRef } : {}),
        ...(policy.controller.roles.submit ? { submit: policy.controller.roles.submit.actionRef } : {}),
        ...(policy.controller.roles.paper ? { paper: policy.controller.roles.paper.actionRef } : {}),
      }),
    } : {}),
    ...(policy.controller.applicationLifecycle ? { applicationCapabilities: policy.controller.applicationLifecycle.capabilities,
      async refreshApplication() {
        statusReadKey = undefined;
        if (controller) {
          const result = await controller.refreshApplication();
          syncApplicantStatus();
          return result;
        }
        if (disposed || cleared || !submittedKey || (!application && !applicationLookup)) throw new Error('native-application-unavailable');
        const expected = authorityGeneration;
        const receipt = await policy.controller.applicationLifecycle!.load(submittedKey);
        if (disposed || cleared || authorityGeneration !== expected || application && (!receipt || receipt.caseLedgerId !== application.caseLedgerId
          || receipt.draftRef !== application.draftRef || application.status === 'submitted' && receipt.status !== 'submitted')) throw new Error('native-application-context-retired');
        application = receipt ? cloneJsonValue(receipt) : undefined; applicationLookup = undefined; freezeMetadata(application); syncApplicantStatus(); emit();
      } } : {}), reviewOptions, selectLocale,
    getStartupRoute(pathname: string): { entryHref: string; entryTitle?: string; requiresHostState: boolean; requiresScreener?: boolean; canRestoreOwnedForm?: boolean; screenerDocuments?: readonly ScreenerDocument[]; signedReviewHref?: string; signedReviewTitle?: string } {
      const match = matchRoute(app, pathname).match;
      const entry = app.entry;
      if (!match || !entry || !supportedEntryRoutes.has(entry)
        || requiredHostRoutes.has(entry) && !canRestoreOwnedForm(entry)) throw new Error('native-entry-route-unavailable');
      const destination = routeHref(entry);
      if (destination.refusal) throw new Error('native-entry-route-unavailable');
      const requiresScreener = protectedScreenerRoutes?.requiresScreening(match.handle) ?? false;
      let signedReviewHref: string | undefined;
      let signedReviewTitle: string | undefined;
      if (signedReviewRoutes.size === 1 && submitSource) {
        const review = [...signedReviewRoutes][0];
        const target = routeHref(review, submitSource.route.params);
        if (requiredHostRoutes.has(review) && !target.refusal && review !== match.handle) {
          signedReviewHref = target.href; signedReviewTitle = review.route.title;
        }
      }
      return { entryHref: destination.href, entryTitle: entry.route.title, canRestoreOwnedForm: canRestoreOwnedForm(match.handle), requiresHostState: requiredHostRoutes.has(match.handle), requiresScreener, screenerDocuments: screenerRoutes.get(match.handle),
        signedReviewHref, signedReviewTitle };
    },
    allocateSurfaceSessionMarker(sessionGeneration: number) {
      if (disposed || sessionGeneration !== authorityGeneration) throw new Error('native-visit-retired');
      return `native-visit:${sessionGeneration}:${++visitMarkerSequence}`;
    },
    /** Register the maintained shell identity before loads, independently of request data. */
    createSurfaceVisit(marker: string, sessionGeneration: number) {
      if (!marker) throw new Error('native-visit-unqualified');
      let ticket: number | undefined;
      let restoredAccess: typeof ownedDraftRestoration;
      let restoredTicket: number | undefined;
      const assertVisit = () => {
        if (disposed || cleared || ticket === undefined || ticket !== visitEpoch || sessionGeneration !== authorityGeneration) throw new Error('native-visit-retired');
      };
      return {
        activate() {
          if (disposed || cleared || sessionGeneration !== authorityGeneration) throw new Error('native-visit-retired');
          ticket = ++visitEpoch;
          if (ownedDraftRestoration) {
            if (ownedDraftRestoration.visit === undefined
              || !controller && !input && ownedDraftRestoration === restoredAccess && ownedDraftRestoration.visit === restoredTicket)
              ownedDraftRestoration.visit = ticket;
            else if (ownedDraftRestoration.visit !== ticket) ownedDraftRestoration = undefined;
            restoredAccess = ownedDraftRestoration; restoredTicket = ticket;
          }
          retireNative('visit-change'); for (const read of reads) read.abort(); reads.clear();
        },
        dispose() {
          if (ticket === visitEpoch) {
            const previousTicket = ticket, access = ownedDraftRestoration;
            // Retire authority immediately. React's synchronous effect replay may
            // reactivate this same visit; a different visit cannot inherit it.
            visitEpoch++; retireNative('visit-change'); for (const read of reads) read.abort(); reads.clear();
            queueMicrotask(() => {
              if (ticket === undefined && access && ownedDraftRestoration === access && access.visit === previousTicket) {
                ownedDraftRestoration = undefined; emit();
              }
            });
          }
          ticket = undefined;
        },
        bindRuntime() {
          const initial = createNativeInitialDataSourceRuntime({ sessionGeneration: marker, assertCurrent: assertVisit,
            sites: initialDataSites.map(site => ({ descriptor: site.descriptor, context: { surfaceId: site.handle.surfaceId,
              surfaceRef: bundle.surfaceRefs?.get(site.handle.surface), routeId: site.handle.routeId, slotId: site.slotId, definitionRef: site.definitionRef } })),
            createPorts: policy.initialDataSources ? () => policy.initialDataSources!({ bundle, bundleExport: policy.bundle, definition: policy.definition,
              publication: policy.publication, sessionGeneration: marker, assertCurrent: assertVisit }) : undefined });
          const requestFor = (request: Parameters<NonNullable<typeof runtime>['dataSourceLoader']>[0]) => {
            const delivery = runtime; const deliveryGeneration = generation;
            assertVisit(); current(deliveryGeneration);
            const provenanceSource = request.descriptor?.source?.runtime?.provenance?.source;
            const isResponseReviewSource = provenanceSource === 'admitted-response-review'
              || provenanceSource?.startsWith('admitted-response-review:');
            const isSharedResponseSource = provenanceSource === 'admitted-signing-cohort:response';
            const isCeremonyStateSource = !isSharedResponseSource && (
              provenanceSource === 'admitted-signing-cohort'
              || provenanceSource?.startsWith('admitted-signing-cohort:')
            );
            if (isResponseReviewSource) {
              if (request.context?.moduleId !== policy.moduleId
                || request.context?.widgetName !== RESPONSE_REVIEW_WIDGET_SHAPE.widgetName) {
                throw new Error('native-signing-scope-unadmitted');
              }
            } else if (isCeremonyStateSource) {
              if (request.context?.moduleId !== policy.moduleId
                || request.context?.widgetName !== SIGNING_CEREMONY_WIDGET_SHAPE.widgetName) {
                throw new Error('native-signing-scope-unadmitted');
              }
            } else if (request.context?.moduleId !== policy.moduleId
              || (request.context?.widgetName !== SIGNING_CEREMONY_WIDGET_SHAPE.widgetName
                && request.context?.widgetName !== RESPONSE_REVIEW_WIDGET_SHAPE.widgetName)) {
              throw new Error('native-signing-scope-unadmitted');
            }
            if (policy.signingScope && !signingScopeAllows(policy.signingScope, request.context)) throw new Error('native-signing-scope-unadmitted');
            if (request.context.sessionGeneration !== marker) throw new Error('native-visit-unqualified');
            return { delivery, request: { ...request, context: { ...request.context, sessionGeneration: deliveryGeneration } } };
          };
          const isApplicantStatusSource = (request: Parameters<NonNullable<typeof runtime>['dataSourceLoader']>[0]) =>
            request.descriptor?.sourceRef === applicantStatusSlot.sourceRef
            && request.context?.slotId === applicantStatusSlot.slotId
            && request.context?.moduleId === applicantStatusSlot.moduleId
            && same(resolveDataSourceDescriptor(catalogs, {
              catalogRef: request.descriptor.catalogRef,
              sourceRef: request.descriptor.sourceRef,
            }), request.descriptor)
            && dataSourceAvailableToWidget(request.descriptor, request.context);
          return {
            ...(native ? { retrySigningResult: async () => {
              assertVisit();
              const expectedAuthority = authorityGeneration; const lease = rendererLease;
              const authority = policy.nativeScreener?.context() ?? {
                signal: nativeLifetime.signal,
                assertCurrent() {
                  if (disposed || cleared || expectedAuthority !== authorityGeneration
                    || lease && (!lease.active || rendererLease !== lease)) throw new Error('native-sign-retry-retired');
                },
              };
              authority.signal.throwIfAborted();
              assertSynchronousGuard(authority.assertCurrent.bind(authority));
              const candidate = publicSnapshot?.prepared;
              if (!controller || !input || !candidate) throw new Error('native-sign-retry-unavailable');
              policy.assertOwner(input.draftKey, candidate.actor.id);
              const result = await controller.retrySign();
              // The durable result is already published; later retirement affects only this visit.
              try { assertVisit(); authority.signal.throwIfAborted(); assertSynchronousGuard(authority.assertCurrent.bind(authority)); }
              catch { retireNative('sign-retry-retired'); }
              return result;
            } } : {}),
            authorizeDataSource: ((request) => {
              if (initial.owns(request)) return initial.authorizeDataSource(request);
              if (request.descriptor?.sourceRef === 'host:qualified-applicant-status') {
                try {
                  assertVisit();
                  if (request.context.sessionGeneration !== marker || !isApplicantStatusSource(request)) {
                    return { status: 'refused', reason: 'native-visit-retired' };
                  }
                  return applicantStatus
                    ? { status: 'authorized' }
                    : { status: 'refused', reason: 'native-state-unavailable' };
                } catch {
                  return { status: 'refused', reason: 'native-visit-retired' };
                }
              }
              try { const captured = requestFor(request); return captured.delivery?.authorizeDataSource(captured.request) ?? { status: 'refused', reason: 'native-state-unavailable' }; }
              catch (error) { return { status: 'refused', reason: error instanceof Error && error.message === 'native-signing-scope-unadmitted' ? 'native-signing-scope-unadmitted' : 'native-visit-retired' }; }
            }) satisfies NonNullable<typeof runtime>['authorizeDataSource'],
            dataSourceLoader: ((request) => {
              if (initial.owns(request)) return initial.dataSourceLoader(request);
              if (request.descriptor?.sourceRef === 'host:qualified-applicant-status') {
                try {
                  assertVisit();
                  if (request.context.sessionGeneration !== marker || !isApplicantStatusSource(request)) {
                    return { status: 'unavailable', reason: 'native-visit-retired' };
                  }
                  if (!applicantStatus) return { status: 'unavailable', reason: 'native-state-unavailable' };
                  const revision = sourceRevisions.get(JSON.stringify([request.descriptor.catalogRef, request.descriptor.sourceRef]))?.revision ?? 1;
                  const recordId = typeof applicantStatus.caseReference === 'string' && applicantStatus.caseReference.trim()
                    ? applicantStatus.caseReference
                    : application?.caseLedgerId ?? 'applicant-status';
                  return { status: 'loaded', value: cloneJsonValue(applicantStatus), freshness: 'fresh', recordId, revision };
                } catch {
                  return { status: 'unavailable', reason: 'native-visit-retired' };
                }
              }
              try { const captured = requestFor(request); return captured.delivery?.dataSourceLoader(captured.request) ?? { status: 'unavailable', reason: 'native-state-unavailable' }; }
              catch (error) { return { status: 'unavailable', reason: error instanceof Error && error.message === 'native-signing-scope-unadmitted' ? 'native-signing-scope-unadmitted' : 'native-visit-retired' }; }
            }) satisfies NonNullable<typeof runtime>['dataSourceLoader'],
            dataSourceRevision: (request: Parameters<NonNullable<typeof runtime>['dataSourceLoader']>[0]) => {
              if (request.descriptor?.sourceRef === 'host:qualified-applicant-status') {
                try {
                  assertVisit();
                  if (request.context.sessionGeneration !== marker || !isApplicantStatusSource(request) || !applicantStatus) {
                    return undefined;
                  }
                  return sourceRevisions.get(JSON.stringify([request.descriptor.catalogRef, request.descriptor.sourceRef]))?.revision;
                } catch {
                  return undefined;
                }
              }
              try {
                const captured = requestFor(request);
                const selected = publicSnapshot?.signed ?? publicSnapshot?.prepared;
                if (!captured.delivery || !input || !selected || !entries.some(entry => same(entry.descriptor, request.descriptor))
                  || !dataSourceAvailableToWidget(request.descriptor, request.context)) return undefined;
                policy.assertOwner(input.draftKey, selected.actor.id);
                return sourceRevisions.get(JSON.stringify([request.descriptor.catalogRef, request.descriptor.sourceRef]))?.revision;
              } catch { return undefined; }
            },
            validateDataSourcePayload: (request: Parameters<NativeInitialDataSourcePorts['validateDataSourcePayload']>[0]) => initial.owns(request)
              ? initial.validateDataSourcePayload(request) : policy.validatePayload(request),
            widgetActionExecutor: async (action: Parameters<NonNullable<typeof controller>['widgetExecutor']>[0]) => {
              let stage: 'host-admission' | 'host-result-fence' = 'host-admission';
              try {
                assertVisit(); if (!controller) throw new Error('native-runtime-unavailable');
                if (action.source?.moduleId !== policy.moduleId
                  || action.source?.widgetName !== SIGNING_CEREMONY_WIDGET_SHAPE.widgetName) {
                  throw new Error('native-signing-scope-unadmitted');
                }
                if (policy.signingScope && (!signingScopeAllows(policy.signingScope, { ...action.source.route, slotId: action.source.slotId, moduleId: action.source.moduleId, widgetName: action.source.widgetName })
                  || action.source.slotId !== policy.signingScope.ceremonySlot || action.source.moduleId !== policy.signingScope.moduleId
                  || action.source.widgetName !== SIGNING_CEREMONY_WIDGET_SHAPE.widgetName)) throw new Error('native-signing-scope-unadmitted');
                const result = await controller.widgetExecutor(action); stage = 'host-result-fence'; assertVisit(); return result;
              } catch (error) {
                if (action.actionRef === policy.controller.roles.submit?.actionRef) reportSubmitFailure(stage);
                throw error;
              }
            },
          };
        },
      };
    },
    async clearDraftAccess() {
      if (clearing) return clearing;
      const selectedKey = input?.draftKey ?? submittedKey;
      if (disposed || !selectedKey) throw new Error('native-runtime-unavailable');
      const key = cloneJsonValue(selectedKey);
      if (!cleared) { stop('clear'); cleared = true; emit(); }
      clearing = policy.clearDraftAccess(key);
      try { await clearing; } finally { clearing = undefined; }
    },
    getSnapshot: () => hostSnapshot,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    widgetExecutor: ((action: Parameters<NonNullable<typeof controller>['widgetExecutor']>[0]) => {
      try {
        if (!controller || disposed || cleared) throw new Error('native-runtime-unavailable'); return controller.widgetExecutor(action);
      } catch (error) {
        if (action.actionRef === policy.controller.roles.submit?.actionRef) reportSubmitFailure('host-admission');
        throw error;
      }
    }),
    async configureSubmittedRuntime(next: RespondentSubmittedRuntimeInput): Promise<Pick<RespondentOwnedRuntime, 'invalidate' | 'dispose'>> {
      const response = next.state.response;
      const responseLocale = response.displayedLocale;
      const selectedLocale = policy.locales.find(document => document.url === responseLocale?.url
        && document.version === responseLocale?.version && document.locale.toLowerCase() === responseLocale?.locale.toLowerCase());
      if (disposed || cleared || controller || input || next.state.kind !== 'submitted'
        || !same(next.definition, policy.definition) || next.state.formVersionId !== policy.publication.formVersionId
        || next.draftKey.formUrl !== policy.definition.url || next.draftKey.formVersion !== policy.definition.version
        || (next.draftKey.subjectRef !== undefined && next.draftKey.subjectRef !== next.state.subjectRef)
        || (next.claim && next.claim.subjectRef !== next.state.subjectRef) || !selectedLocale || !response.id
        || response.definitionUrl !== policy.definition.url || response.definitionVersion !== policy.definition.version) {
        throw new Error('native-submitted-context-refused');
      }
      application = next.state.application ? cloneJsonValue(next.state.application) : undefined; freezeMetadata(application);
      applicationLookup = next.state.applicationLookup ? cloneJsonValue(next.state.applicationLookup) : undefined; freezeMetadata(applicationLookup);
      submittedKey = cloneJsonValue(next.draftKey); freezeMetadata(submittedKey);
      responseId = response.id; locale = selectedLocale.locale;
      submitted = Object.freeze({ referenceNumber: response.id, recordKind: 'response' });
      fence(); syncApplicantStatus(); emit();
      return { invalidate: () => { if (!disposed) { stop('clear'); emit(); } }, dispose: () => {} };
    },
    async configureRuntime(next: RespondentOwnedRuntimeInput): Promise<RespondentOwnedRuntime> {
      const admission = ++rendererAdmission;
      const expectedAuthority = authorityGeneration; const expectedVisit = visitEpoch;
      const assertAdmission = () => {
        if (admission !== rendererAdmission || disposed || cleared || expectedAuthority !== authorityGeneration || expectedVisit !== visitEpoch)
          throw new Error('native-renderer-admission-retired');
      };
      if (!input && ownedDraftRestoration?.kind === 'initialized'
        && (!same(next.draftKey, ownedDraftRestoration.draftKey) || next.restoredResponse || next.restoredSavedDraft || next.restoredSigning)) {
        ownedDraftRestoration = undefined; throw new Error('native-initialization-restoration-changed');
      }
      if (!input && ownedDraftRestoration?.kind === 'saved' && !sameSavedDraft(ownedDraftRestoration.signed ? next.restoredSigning : next.restoredSavedDraft, ownedDraftRestoration.saved)) {
        ownedDraftRestoration = undefined; throw new Error('native-owned-restoration-changed');
      }
      if (disposed || cleared || submitted || !same(next.definition, policy.definition) || (responseId && next.restoredResponse && next.restoredResponse.id !== responseId)
        || (input && !same(input.draftKey, next.draftKey))) throw new Error('native-runtime-context-refused');
      responseId ??= next.restoredResponse?.id ?? generateIdempotencyKey();
      // A returning form lease keeps the session's selected language. The first
      // lease alone adopts Runtime's already-qualified saved Locale pin.
      if (input) next.engine.setLocale(locale);
      else locale = next.activeLocale;
      next = { ...next, draftKey: cloneJsonValue(next.draftKey), claim: cloneJsonValue(next.claim),
        restoredResponse: next.restoredResponse ? cloneJsonValue(next.restoredResponse) : undefined,
        restoredSavedDraft: next.restoredSavedDraft ? cloneJsonValue(next.restoredSavedDraft) : undefined,
        restoredSigning: next.restoredSigning ? cloneJsonValue(next.restoredSigning) : undefined,
        restoredPendingSign: next.restoredPendingSign ? cloneJsonValue(next.restoredPendingSign) : undefined, activeLocale: locale };
      if (!input) checkpointState = next.restoredResponse ? 'saved' : 'unsaved';
      if (!input && next.restoredApplication) { application = cloneJsonValue(next.restoredApplication); freezeMetadata(application); }
      if (!input && next.restoredApplicationLookup) { applicationLookup = cloneJsonValue(next.restoredApplicationLookup); freezeMetadata(applicationLookup); }
      input = next;
      freezeMetadata(input.draftKey); freezeMetadata(input.claim); freezeMetadata(input.restoredResponse);
      rendererEngine = next.engine;
      const title = next.engine.getFormVM().title.value;
      if (typeof title === 'string') formTitle = title;
      if (!controller) {
        if (next.restoredSavedDraft && (next.restoredPendingSign || next.restoredSigning)) throw new Error('native-saved-restoration-ambiguous');
        start(next.restoredResponse);
        if (next.restoredSavedDraft) {
          // A historical unsigned screening association belongs to this exact saved revision.
          // Only the user's ordinary Save may create a successor for a new screening act.
          if (screener) {
            const { draftKey, draft, actor, response } = next.restoredSavedDraft;
            restoredScreenerCheckpoint = cloneJsonValue({ draftKey, draft, actor, response });
          }
          const expected = authorityGeneration;
          await controller!.restoreSavedDraft(next.restoredSavedDraft); assertAdmission();
          if (policy.controller.completion?.kind === 'task' && next.restoredSavedDraft.evidence.taskDraft?.taskPrefill) assembleNativeTaskPrefill(policy.definition, next.restoredSavedDraft, next.restoredSavedDraft.response.data);
          if (disposed || cleared || authorityGeneration !== expected) throw new Error('native-saved-restoration-retired');
        }
        if (next.restoredPendingSign) {
          await controller!.restorePending(next.restoredPendingSign, native && !next.restoredPendingSign.response.extensions?.['x-formspec-signing-content'] ? true : undefined); assertAdmission();
        }
        if (next.restoredSigning) {
          if (!same(next.restoredSigning.response, next.restoredResponse)) throw new Error('native-signed-restoration-mismatch');
          const expected = authorityGeneration;
          await controller!.restoreSigned(next.restoredSigning); assertAdmission();
          await pendingDelivery; assertAdmission();
          if (disposed || authorityGeneration !== expected || !native && !runtime) throw new Error('native-signed-restoration-retired');
        }
      }
      assertAdmission();
      const scope = policy.semanticScope(responseId, ++renderInstance);
      if (scope.responseId !== responseId) throw new Error('native-response-scope-refused');
      applicationFlags(); syncApplicantStatus();
      next.engine.setInstanceValue(policy.readiness.instance, policy.readiness.ownedPath, publicSnapshot!.owned);
      next.engine.setInstanceValue(policy.readiness.instance, policy.readiness.readyPath, true); emit();
      let active = true;
      let leasedEngine = next.engine;
      let release = () => {}; let releaseTitle = () => {};
      const lease = { active: true, exchange: next.exchangeEngine, rebind: (engine: IFormEngine) => {
        release(); releaseTitle(); leasedEngine = engine; rendererEngine = engine; bind(); applicationFlags();
        engine.setInstanceValue(policy.readiness.instance, policy.readiness.ownedPath, publicSnapshot!.owned);
        engine.setInstanceValue(policy.readiness.instance, policy.readiness.readyPath, true); emit();
      } };
      rendererLease = lease;
      function bind() {
        const watched = leasedEngine;
        const answers = () => canonicalize(watched.getFieldPaths().map(path => [path, watched.signals[path]?.value]));
        let previous = answers();
        releaseTitle = preactReactiveRuntime.effect(() => {
          if (!active || disposed || rendererEngine !== watched) return;
          const title = watched.getFormVM().title.value;
          if (typeof title === 'string' && title !== formTitle) { formTitle = title; emit(); }
        });
        release = preactReactiveRuntime.effect(() => {
          void watched.structureVersion.value;
          for (const path of watched.getFieldPaths()) void watched.signals[path]?.value;
          const value = answers();
          if (active && value !== previous) {
            previous = value; checkpointState = 'unsaved'; pendingCheckpoint = false; const saved = publicSnapshot?.saved?.response; stop('edit'); start(saved);
            watched.setInstanceValue(policy.readiness.instance, policy.readiness.readyPath, true); emit();
          }
        });
      }
      bind(); emit();
      return { responseActionInvoker: async action => {
        const actionDoc = action.document;
        const fullDocument = actionDoc ? bundle.responseActions.find(doc =>
          doc.version === actionDoc.version
          && same(doc.targetDefinition, actionDoc.targetDefinition)
          && same(doc['x-formspec-runtime'], actionDoc['x-formspec-runtime'])
          && actionDoc.actions.every(candidate => doc.actions.some(admitted => same(admitted, candidate)))
        ) : undefined;
        if (fullDocument && !same(fullDocument, actionDoc)) {
          const mappedActionRef = !publicSnapshot?.owned
            && action.actionRef === policy.controller.roles.saveOwned?.actionRef
            && same(policy.controller.roles.saveInitial?.document, fullDocument)
            ? policy.controller.roles.saveInitial!.actionRef
            : action.actionRef;
          action = { ...action, document: fullDocument, actionRef: mappedActionRef };
        }
        const expected = authorityGeneration; const expectedVisit = visitEpoch;
        if (!active || disposed) throw new Error('native-renderer-retired');
        const assertCurrent = () => {
          if (!active || disposed || cleared || authorityGeneration !== expected || visitEpoch !== expectedVisit || rendererLease !== lease) throw new Error('native-renderer-retired');
        };
        const refreshSavedFacts = async (lifetime: { signal: AbortSignal; assertCurrent: () => void }) => {
          lifetime.signal.throwIfAborted(); lifetime.assertCurrent(); assertCurrent();
          const saved = publicSnapshot?.saved;
          const sourceAuthority = policy.nativeScreener?.context();
          const explicitPrepare = action.actionRef === policy.controller.roles.prepare?.actionRef
            && same(action.document, policy.controller.roles.prepare.document);
          if (!native || !saved || explicitPrepare && (publicSnapshot?.signed || saved.response.authoredSignatures?.length)
            || !['saved', 'failed'].includes(checkpointState) || !same(responseData(leasedEngine.getResponse({ profile: 'off' }).data, saved), saved.response.data))
            throw new Error('native-saved-facts-refresh-unavailable');
          const assertSavedCurrent = (saving = false) => {
            lifetime.signal.throwIfAborted(); lifetime.assertCurrent(); assertCurrent();
            sourceAuthority?.signal.throwIfAborted();
            if (sourceAuthority) assertSynchronousGuard(sourceAuthority.assertCurrent.bind(sourceAuthority));
            if (!(saving && checkpointState === 'saving' && publicSnapshot?.phase === 'saveOwned' || ['saved', 'failed'].includes(checkpointState)) || !sameSavedDraft(publicSnapshot?.saved, saved)
              || explicitPrepare && !!publicSnapshot?.signed
              || !same(responseData(leasedEngine.getResponse({ profile: 'off' }).data, saved), saved.response.data)) throw new Error('native-saved-facts-context-retired');
            policy.assertOwner(saved.draftKey, saved.actor.id);
          };
          assertSavedCurrent();
          if (savedFactsRefresh) return savedFactsRefresh;
          const pending = (async () => {
            assertSavedCurrent();
            if (!historicalScreenerCheckpoint(saved)) {
              await qualifyCommitted(saved, { signal: lifetime.signal, assertCurrent: assertSavedCurrent }); assertSavedCurrent();
            }
            if (!currentPrepareFacts() && screener && !publicSnapshot?.signed && (explicitPrepare || !publicSnapshot?.prepared)) {
              const admission = policy.controller.roles.saveOwned;
              if (!policy.nativeScreener?.retention.refresh) throw new Error('native-facts-pending-save-required');
              if (!admission) throw new Error('native-saved-facts-save-unavailable');
              await screener.refreshSaved(saved, () => assertSavedCurrent()); assertSavedCurrent();
              const result = await controller!.invokeDefinitionAction({ document: admission.document, actionRef: admission.actionRef,
                invocationContext: { invocationId: generateIdempotencyKey() }, ports: { ...action.ports,
                  submit: options => {
                    assertSavedCurrent();
                    return { response: cloneJsonValue(saved.response), validationReport: frozenValidationReport(leasedEngine, saved.response, options.profile ?? 'live', saved) };
                  } } }, { assertBeforeDispatch: () => assertSavedCurrent(true) });
              lifetime.signal.throwIfAborted(); lifetime.assertCurrent(); assertCurrent();
              if (('invocation' in result ? result.invocation : result).status !== 'completed') throw new Error('native-saved-facts-save-failed');
            }
            const committed = publicSnapshot?.saved;
            if (!nativeCandidate || nativeReadiness !== 'ready' || !sameSavedDraft(nativeCandidate.saved, committed))
              throw new Error('native-saved-facts-refresh-unavailable');
            nativeCandidate.facts.assertReady();
          })();
          savedFactsRefresh = pending;
          try { await pending; } finally { if (savedFactsRefresh === pending) savedFactsRefresh = undefined; }
        };
        if (action.actionRef === policy.controller.roles.prepare?.actionRef && same(action.document, policy.controller.roles.prepare.document)) assertSigningLanguageReady();
        let refreshedPrepare = false;
        if (native && action.actionRef === policy.controller.roles.prepare?.actionRef && same(action.document, policy.controller.roles.prepare.document) && !currentPrepareFacts()) {
          if (!policy.nativeScreener?.retention.refresh || ['saveInitial', 'saveOwned'].includes(publicSnapshot?.phase ?? '')) {
            if (prepareCandidateCurrent()) factsUnavailable();
            throw new Error('native-facts-pending-save-required');
          }
          await refreshSavedFacts({ signal: nativeLifetime.signal, assertCurrent });
          refreshedPrepare = true;
        }
        // React's original submit callback owns the pre-exchange engine. A fresh
        // Prepare must capture validation and Response from the installed engine.
        const invocation = refreshedPrepare ? { ...action, ports: { ...action.ports, submit: (options: Parameters<NonNullable<typeof action.ports.submit>>[0]) => {
          assertCurrent();
          const detail = leasedEngine.getResponseSnapshot({ profile: options.validationTuple.persistence === 'complete-response' ? 'on-submit' : 'off', id: responseId }, options.profile);
          assertCurrent(); return detail;
        } } } : action;
        const taskPrefill = (publicSnapshot?.saved ?? input?.restoredSavedDraft)?.evidence.taskDraft?.taskPrefill;
        const assembledInvocation = policy.controller.completion?.kind === 'task' && taskPrefill && invocation.ports.submit
          ? { ...invocation, ports: { ...invocation.ports,
            submit: (options: Parameters<NonNullable<typeof invocation.ports.submit>>[0]) => {
              assertCurrent();
              const detail = invocation.ports.submit!(options);
              if (!detail) return detail;
              const response = { ...detail.response, data: responseData(detail.response.data) };
              assertCurrent(); return { ...detail, response };
            } } }
          : invocation;
        const result = hostEvents.owns(action.document, action.actionRef)
          ? await hostEvents.invoke(action, { signal: nativeLifetime.signal, assertCurrent, refreshSavedFacts })
          : await controller!.definitionInvoker(assembledInvocation);
        if (!active || disposed || authorityGeneration !== expected) throw new Error('native-renderer-retired');
        return result;
      }, semanticControlScope: scope,
      ...(native ? { afterMount: async () => { const saved = publicSnapshot?.saved; if (saved && active) await qualifyCommitted(saved); } } : {}),
      getCompletionGeneration: () => authorityGeneration,
      invalidate: () => { if (active) { active = false; lease.active = false; stop('clear'); if (rendererEngine === leasedEngine) rendererEngine = undefined; emit(); } },
      dispose: () => {
        active = false; lease.active = false; release(); releaseTitle(); leasedEngine.setInstanceValue(policy.readiness.instance, policy.readiness.readyPath, false);
        if (rendererLease === lease) { rendererLease = undefined; retireNative('renderer-dispose'); }
        if (rendererEngine === leasedEngine) { rendererEngine = undefined; emit(); }
      } };

    },
    dispose() { if (disposed) return; disposed = true; stop('dispose'); native?.dispose(); emit(); unsubscribeController?.(); listeners.clear(); },
  };
}

function* walkAdmittedSlots<T>(slots: readonly SlotPlan<T>[]): Generator<SlotPlan<T>> {
  for (const slot of slots) {
    yield slot;
    if (slot.slotType === 'embed-route') yield* walkAdmittedSlots(slot.slots);
  }
}

export function captureFields(engine: IFormEngine, response: FormResponse): ResponseReviewData['presentation']['fields'] {
  return captureResponseFieldMetadata(engine.definition, response, {
    label(path) {
      const label = engine.getItemLabelSignal(path)?.value;
      if (typeof label !== 'string' || !label) throw new Error('native-review-label-unavailable');
      return label;
    },
    options(path) {
      const field = engine.getFieldVM(path);
      if (!field) throw new Error('native-review-field-unavailable');
      return field.options.value;
    },
  });
}
function same(a: unknown, b: unknown) { return canonicalize(a) === canonicalize(b); }
function atPath(data: unknown, path: string): unknown {
  return path.replace(/\[(\d+)\]/g, '.$1').split('.').reduce<unknown>((value, key) => value && typeof value === 'object'
    && Object.hasOwn(value, key) ? (value as Record<string, unknown>)[key] : undefined, data);
}
export type NativePackageSigningHost = ReturnType<typeof createNativePackageSigningHost>;
function freezeMetadata(value: unknown): void {
  if (value && typeof value === 'object') { for (const child of Object.values(value)) freezeMetadata(child); Object.freeze(value); }
}

/** ValidationReport.timestamp records when validation ran, rather than its findings. */
function validationMeaning(report: ValidationReport) {
  const { timestamp: _validatedAt, ...findings } = report;
  return findings;
}

/** Prepared/signed results add ceremony metadata; saved identity includes every
 * owning SavedResponseDraft field without changing the original result object. */
function savedDraftIdentity(saved: SavedResponseDraft | undefined) {
  if (!saved) return saved;
  const { draftKey, response, draft, actor, evidence } = saved;
  return { draftKey, response, draft, actor, evidence };
}
function sameSavedDraft(a: SavedResponseDraft | undefined, b: SavedResponseDraft | undefined) {
  return same(savedDraftIdentity(a), savedDraftIdentity(b));
}

function toQualifiedApplicantStatus(
  resource: ApplicantStatusResource | Readonly<Record<string, unknown>>,
  app: NonNullable<ResponseActionControllerSnapshot['application']>,
  activeLocale: string,
): Readonly<Record<string, unknown>> {
  if ('caseReference' in resource && 'notices' in resource && 'freeHelp' in resource && 'paperAlternative' in resource && 'retention' in resource) {
    return cloneJsonValue(resource as Record<string, unknown>);
  }
  const detail = resource as ApplicantCaseDetail;
  const status = detail.summary.lifecycleState === 'completed'
    ? 'approved'
    : detail.summary.lifecycleState === 'terminated'
      ? 'denied'
      : detail.openTasks.length > 0
        ? 'waiting'
        : app.status === 'submitted'
          ? 'received'
          : 'started';
  const noticeLocale: 'en' | 'es-US' = activeLocale === 'es-US' ? 'es-US' : 'en';
  return {
    caseReference: app.caseReference || detail.summary.id,
    status,
    requestedItems: detail.openTasks.map(task => task.title),
    currentNoticeRef: detail.recentNotifications[0]?.id ?? null,
    notices: detail.recentNotifications.map(notice => ({
      kind: notice.kind,
      reason: notice.title,
      requestedItems: [] as string[],
      sentAt: notice.createdAt ?? null,
      dueDate: null,
      locale: noticeLocale,
      otherLanguageHelp: 'Free help is available in English and Spanish.',
    })),
    freeHelp: 'Free help is available in English and Spanish.',
    paperAlternative: 'Mail or in-person paper service remains available.',
    retention: 'Retained according to program record rules.',
  };
}
