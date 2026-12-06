import { invokeResponseActionAsync, resolveResponseAction, type FormEngineOptions } from '@formspec-org/engine/render';
import {
  createBundleComponentResolver,
  createSessionBoundaryDataSourceAuthorizer,
  filingAction,
  flattenRegistryEntries,
  responseSourceLoader,
  type DataSourceLoader,
  type DraftKey,
  type DraftRecord,
  type DraftStartInput,
  type DraftStartResult,
  type ResolvedBundle,
  type StatusReader,
} from '@formspec-org/surface';
import type { DraftActionInvoker, SurfaceWidgetActionExecutor } from '@formspec-org/surface-react';
import { starterWidgetModule, type SurfaceHostAdapters } from '@formspec-org/surface-react';
import type {
  DefinitionResponseSelectionRequest,
  FormDefinition,
  ResponseSelectionDelivery,
  ResponseSelectionOutcome,
} from '@formspec-org/types';
import {
  canonicalPinDelivery,
  HttpDraftPort,
  HttpResponseSelector,
  type FormTargetResolver,
  type ResolvedFormTarget,
} from '../adapters/http/draft-port.ts';
import { HttpGrantedSpacesAdapter } from '../adapters/http/granted-spaces.ts';
import { defaultFormIdResolver, type FormIdResolver } from '../adapters/http/form-id.ts';
import { HttpClient, type FetchLike } from '../adapters/http/http-client.ts';
import { createWosReviewDispositionStatusReader } from '../adapters/http/wos-review-dispositions.ts';
import { HttpWosReviewMemosClient } from '../adapters/http/wos-review-memos.ts';
import { createWosWorkflowActionExecutor } from './wos-workflow-actions.ts';
import { createSurfaceDataSourcePayloadValidator } from '../adapters/schema/index.ts';
import type { GrantedSpace, GrantedSpacesPort } from '../ports/granted-spaces.ts';
import {
  createGrantedSpacesHostBinding,
  type GrantedSpacesHostBinding,
} from '../shared/granted-spaces.ts';
import { isRecord } from '../shared/is-record.ts';
import { parseScopeKey, type ScopeKey } from '../shared/scope-key.ts';

export interface HostedSurfaceRuntimeConfig {
  readonly baseUrl: string;
  /** Active Surface scope label (or 64-hex scope key). */
  readonly scope: string;
  /** Optional mapping from Surface scope labels to 64-hex `x-stack-scope-key` headers. */
  readonly scopeKeys?: Readonly<Record<string, ScopeKey>>;
  readonly defaultScopeKey?: ScopeKey;
  /** When true, strictly pins every operation on this runtime to `config.scope`. */
  readonly pinScope?: boolean;
  readonly accessToken?:
    | string
    | ((scope?: string) => Promise<string | undefined> | string | undefined);
  readonly fetchImpl?: FetchLike;
  readonly resolveForm?: FormTargetResolver;
  readonly formIdResolver?: FormIdResolver;
  readonly definitions?: ReadonlyMap<string, FormDefinition>;
  readonly author?: { readonly id: string; readonly name?: string; readonly role?: string };
  /** Optional fallback data source loader for non-response sources. */
  readonly baseDataSourceLoader?: DataSourceLoader;
  /** Optional widget action executor override; defaults to WOS workflow executor when `wosBaseUrl` is set. */
  readonly widgetActionExecutor?: SurfaceWidgetActionExecutor;
  /** Whether `readSummaries` requests filing/disposition joins (default `true`). */
  readonly includeFilings?: boolean;
  /** Optional resolved Surface bundle supplying definition, widget, component, authorizer, and schema validation defaults. */
  readonly bundle?: ResolvedBundle;
  /** Optional WOS base URL for byte-hash-verified review disposition enrichment in `readSummaries`. */
  readonly wosBaseUrl?: string;
  /** Optional WOS bearer credential provider (defaults to `accessToken`). */
  readonly wosAccessToken?:
    | string
    | ((scope?: string) => Promise<string | undefined> | string | undefined);
  /** Optional HTTP transport for WOS calls (defaults to `fetchImpl`). */
  readonly wosFetchImpl?: FetchLike;
  /** Custom FEL extension functions keyed by function name (Core §3.12). */
  readonly extensionFunctions?: FormEngineOptions['extensionFunctions'];
  /** Custom host extension constraint evaluators keyed by extension name (Core §8.1). */
  readonly extensionConstraints?: FormEngineOptions['extensionConstraints'];
}

export interface DefinitionInstanceResolutionBundle {
  readonly outcomes: ReadonlyMap<string, ResponseSelectionOutcome>;
  readonly deliveries: Readonly<Record<string, ResponseSelectionDelivery>>;
}

export interface HostedSurfaceRuntime {
  readonly scope: string;
  readonly draftPort: HttpDraftPort;
  readonly responseSelector: HttpResponseSelector;
  /** Scoped WOS review-memos client, populated when `wosBaseUrl` is configured. */
  readonly reviewMemos?: HttpWosReviewMemosClient;
  readonly adapters: SurfaceHostAdapters;
  readonly startUnit: (
    input: DraftStartInput & { readonly expectedPins?: DraftRecord['pins'] },
  ) => Promise<DraftStartResult>;
  readonly resolveDefinitionInstances: (
    definition: FormDefinition,
    key: DraftKey,
    pins?: DraftRecord['pins'],
    signal?: AbortSignal,
  ) => Promise<DefinitionInstanceResolutionBundle>;
}

function resolveScopeKeyFor(
  scope: string,
  scopeKeys?: Readonly<Record<string, ScopeKey>>,
  defaultScopeKey?: ScopeKey,
): ScopeKey | undefined {
  if (scopeKeys && Object.hasOwn(scopeKeys, scope)) {
    const mapped = scopeKeys[scope];
    return mapped === undefined ? undefined : parseScopeKey(mapped);
  }
  if (/^[0-9a-f]{64}$/.test(scope)) {
    return parseScopeKey(scope);
  }
  if (scopeKeys && Object.keys(scopeKeys).length > 0) {
    return undefined;
  }
  return defaultScopeKey === undefined ? undefined : parseScopeKey(defaultScopeKey);
}

function matchesExpectedPin(
  expected: ResponseSelectionDelivery,
  actual: ResponseSelectionDelivery,
): boolean {
  if (!actual.pinned) return false;
  if (actual.valueDigest !== expected.valueDigest || actual.none !== expected.none) {
    return false;
  }
  if (actual.records.length !== expected.records.length) {
    return false;
  }
  for (let i = 0; i < expected.records.length; i += 1) {
    const exp = expected.records[i]!;
    const act = actual.records[i]!;
    if (
      act.responseId !== exp.responseId ||
      act.definitionVersion !== exp.definitionVersion ||
      act.responseHash !== exp.responseHash
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Builds `DefinitionResponseSelectionRequest` entries for every `response`-backed
 * instance declared in `definition.instances`, honoring retained `at-open` pins.
 */
export function buildDefinitionSelectionRequests(
  definition: FormDefinition,
  key: DraftKey,
  pins?: DraftRecord['pins'],
): DefinitionResponseSelectionRequest[] {
  const requests: DefinitionResponseSelectionRequest[] = [];
  for (const [name, instance] of Object.entries(definition.instances ?? {})) {
    if (!instance.response) continue;
    const pin = pins && Object.hasOwn(pins, name) ? pins[name] : undefined;
    // A resumed at-open read must never silently select a replacement.
    if (pins && instance.response.pin === 'at-open' && !pin) continue;
    requests.push({
      key: name,
      kind: 'definition',
      scope: key.scope,
      selection: instance.response,
      ...(key.subject ? { consumerSubject: { ...key.subject.keys } } : {}),
      ...(instance.schema ? { projection: Object.keys(instance.schema) } : {}),
      ...(instance.data !== undefined ? { fallback: instance.data } : {}),
      ...(pin ? { pin } : {}),
    });
  }
  return requests;
}

/**
 * Composes `HttpDraftPort` and `HttpResponseSelector` into hosted Surface runtime
 * adapters (`SurfaceHostAdapters`) for `<BrowserSurfaceApp>` / `<SurfaceApp>`.
 */
export function createHostedSurfaceRuntime(
  config: HostedSurfaceRuntimeConfig,
): HostedSurfaceRuntime {
  const formIdResolver = config.formIdResolver ?? defaultFormIdResolver;
  const resolvedScopeKey = resolveScopeKeyFor(
    config.scope,
    config.scopeKeys,
    config.defaultScopeKey,
  );
  const pinnedScope = config.pinScope ? config.scope : undefined;
  const effectiveScopeKeys: Readonly<Record<string, ScopeKey>> | undefined =
    resolvedScopeKey !== undefined
      ? { ...(config.pinScope ? {} : config.scopeKeys), [config.scope]: resolvedScopeKey }
      : config.scopeKeys;

  const resolveForm =
    config.resolveForm ??
    createCachedFormTargetResolver({
      baseUrl: config.baseUrl,
      scopeKeys: effectiveScopeKeys,
      defaultScopeKey: resolvedScopeKey,
      pinnedScope,
      accessToken: config.accessToken,
      fetchImpl: config.fetchImpl,
      formIdResolver,
    });

  const filingStatusReader: StatusReader = (queries, input) => readSummaries(queries, input);
  const draftPort = new HttpDraftPort({
    baseUrl: config.baseUrl,
    ...(effectiveScopeKeys ? { scopeKeys: effectiveScopeKeys } : {}),
    ...(resolvedScopeKey !== undefined ? { defaultScopeKey: resolvedScopeKey } : {}),
    defaultScope: config.scope,
    ...(pinnedScope !== undefined ? { pinnedScope } : {}),
    resolveForm,
    ...(config.accessToken !== undefined
      ? {
          accessToken:
            typeof config.accessToken === 'function'
              ? (scope: string) =>
                  (
                    config.accessToken as (
                      scope?: string,
                    ) => Promise<string | undefined> | string | undefined
                  )(scope)
              : config.accessToken,
        }
      : {}),
    ...(config.fetchImpl ? { fetchImpl: config.fetchImpl } : {}),
    ...(config.includeFilings !== undefined ? { includeFilings: config.includeFilings } : {}),
    ...(config.wosBaseUrl?.trim() && { statusReader: filingStatusReader }),
  });

  const responseSelector = new HttpResponseSelector({
    baseUrl: config.baseUrl,
    ...(effectiveScopeKeys ? { scopeKeys: effectiveScopeKeys } : {}),
    ...(resolvedScopeKey !== undefined ? { scopeKey: resolvedScopeKey } : {}),
    defaultScope: config.scope,
    ...(pinnedScope !== undefined ? { pinnedScope } : {}),
    ...(config.accessToken !== undefined ? { accessToken: config.accessToken } : {}),
    ...(config.fetchImpl ? { fetchImpl: config.fetchImpl } : {}),
  });

  const responseLoader = responseSourceLoader(responseSelector);
  const dataSourceLoader: DataSourceLoader = async (request) => {
    if (request.responseSelection !== undefined) {
      return responseLoader(request);
    }
    if (config.baseDataSourceLoader) {
      const result = await config.baseDataSourceLoader(request);
      if (result.status === 'loaded') return result;
      if (request.descriptor.sourceRef !== 'host:workflow-actor' || !config.author) {
        return result;
      }
    }
    if (request.descriptor.sourceRef === 'host:workflow-actor' && config.author) {
      return {
        status: 'loaded',
        catalogRef: request.descriptor.catalogRef,
        sourceRef: request.descriptor.sourceRef,
        freshness: 'fresh',
        value: {
          id: config.author.id,
          displayName: config.author.name ?? config.author.id,
          ...(config.author.role ? { role: config.author.role } : {}),
        },
      };
    }
    return { status: 'unavailable', reason: 'Data source unavailable' };
  };

  const bundle = config.bundle;
  const effectiveDefinitions = config.definitions ?? bundle?.definitions;

  // SurfaceRoute sets previewScope to undefined when readSummaries is supplied directly;
  // default unset previewScope back to config.scope while keeping explicit mismatch enforcement.
  const scopedReadSummaries: typeof draftPort.readSummaries = (queries, input) =>
    draftPort.readSummaries(queries, {
      ...input,
      previewScope: input.previewScope ?? config.scope,
    });

  const wosBaseUrl = config.wosBaseUrl?.trim();
  const wosToken = config.wosAccessToken ?? config.accessToken;
  const wosFetch = config.wosFetchImpl ?? config.fetchImpl;
  const reviewMemos = wosBaseUrl
    ? new HttpWosReviewMemosClient({
        baseUrl: wosBaseUrl,
        ...(resolvedScopeKey !== undefined ? { scopeKey: resolvedScopeKey } : {}),
        ...(wosToken !== undefined
          ? {
              accessToken:
                typeof wosToken === 'function' ? () => wosToken(config.scope) : wosToken,
            }
          : {}),
        ...(wosFetch !== undefined ? { fetchImpl: wosFetch } : {}),
      })
    : undefined;
  const readSummaries = wosBaseUrl
    ? createWosReviewDispositionStatusReader({
        baseReadSummaries: scopedReadSummaries,
        wosBaseUrl,
        ...(resolvedScopeKey !== undefined ? { scopeKey: resolvedScopeKey } : {}),
        ...(effectiveScopeKeys ? { scopeKeys: effectiveScopeKeys } : {}),
        ...(wosToken !== undefined ? { accessToken: wosToken } : {}),
        ...(wosFetch !== undefined ? { fetchImpl: wosFetch } : {}),
      })
    : scopedReadSummaries;
  const widgetActionExecutor =
    config.widgetActionExecutor
    ?? (reviewMemos ? createWosWorkflowActionExecutor({ reviewMemos }).widgetActionExecutor : undefined);

  const definitionActionInvoker: DraftActionInvoker = async ({
    document, actionRef, ports, nodeId, invocationContext, draftFence,
  }) => {
    const { action } = resolveResponseAction(document, actionRef, nodeId);
    if (filingAction(document, action) !== 'submit') {
      return invokeResponseActionAsync(document, actionRef, ports, nodeId, invocationContext);
    }
    const invocation = await invokeResponseActionAsync(document, actionRef, {
      ...ports,
      dispatchHostEvent: () => {},
      dispatchEffect: effect => ({ type: effect.type, status: 'succeeded' }),
    }, nodeId, invocationContext);
    if (invocation.status !== 'completed') return invocation;
    if (!draftFence || !invocation.detail?.response) {
      return { ...invocation, status: 'failed', failureReason: 'Hosted submission requires a saved draft revision.' };
    }
    const result = await draftPort.submitDraft(draftFence, invocation.detail.response);
    if ('failureReason' in result) {
      return { ...invocation, status: 'failed', failureReason: result.failureReason };
    }
    return { ...invocation, detail: { ...invocation.detail, ...result } };
  };

  const widgetModuleIds = bundle
    ? [...new Set(bundle.manifest.modules?.map((module) => module.id) ?? [])]
    : [];
  const registryEntries = bundle ? flattenRegistryEntries(bundle.registries).entries : [];
  const resolveDefinitionComponent = bundle ? createBundleComponentResolver(bundle) : undefined;
  const authorizeDataSource = bundle
    ? createSessionBoundaryDataSourceAuthorizer(bundle)
    : undefined;
  const validateDataSourcePayload = bundle
    ? createSurfaceDataSourcePayloadValidator()
    : undefined;

  const adapters: SurfaceHostAdapters = {
    draftStorage: {
      scope: config.scope,
      port: draftPort,
      ...(effectiveDefinitions ? { definitions: effectiveDefinitions } : {}),
      ...(registryEntries.length > 0 ? { registryEntries } : {}),
      ...(config.extensionFunctions !== undefined
        ? { extensionFunctions: config.extensionFunctions }
        : {}),
      ...(config.extensionConstraints !== undefined
        ? { extensionConstraints: config.extensionConstraints }
        : {}),
      ...(config.author ? { author: config.author } : {}),
    },
    ...(config.extensionFunctions !== undefined
      ? { extensionFunctions: config.extensionFunctions }
      : {}),
    ...(config.extensionConstraints !== undefined
      ? { extensionConstraints: config.extensionConstraints }
      : {}),
    responses: responseSelector,
    readSummaries,
    definitionActionInvoker,
    ...(widgetActionExecutor ? { widgetActionExecutor } : {}),
    dataSourceLoader,
    ...(widgetModuleIds.length > 0
      ? { widgetModules: widgetModuleIds.map((id) => starterWidgetModule(id)) }
      : {}),
    ...(resolveDefinitionComponent ? { resolveDefinitionComponent } : {}),
    ...(authorizeDataSource ? { authorizeDataSource } : {}),
    ...(validateDataSourcePayload ? { validateDataSourcePayload } : {}),
  };

  return {
    scope: config.scope,
    draftPort,
    responseSelector,
    ...(reviewMemos ? { reviewMemos } : {}),
    adapters,
    startUnit: (input) => draftPort.startUnit(input),
    async resolveDefinitionInstances(definition, key, pins, signal) {
      const requests = buildDefinitionSelectionRequests(definition, key, pins);
      if (requests.length === 0) {
        return { outcomes: new Map(), deliveries: {} };
      }
      const rawOutcomes = await responseSelector.select(requests, signal);
      const outcomes = new Map<string, ResponseSelectionOutcome>();
      const deliveries: Record<string, ResponseSelectionDelivery> = {};
      for (const req of requests) {
        const outcome = rawOutcomes.get(req.key);
        if (!outcome) continue;
        if (outcome.status === 'available' && req.pin !== undefined) {
          if (!matchesExpectedPin(req.pin, outcome)) {
            outcomes.set(req.key, { status: 'unavailable' });
            continue;
          }
        }
        outcomes.set(req.key, outcome);
        if (outcome.status === 'available') {
          deliveries[req.key] = canonicalPinDelivery(outcome);
        }
      }
      return { outcomes, deliveries };
    },
  };
}

function createCachedFormTargetResolver(input: {
  readonly baseUrl: string;
  readonly scopeKeys?: Readonly<Record<string, ScopeKey>>;
  readonly defaultScopeKey?: ScopeKey;
  readonly pinnedScope?: string;
  readonly accessToken?: HostedSurfaceRuntimeConfig['accessToken'];
  readonly fetchImpl?: FetchLike;
  readonly formIdResolver: FormIdResolver;
}): FormTargetResolver {
  const cache = new Map<string, ResolvedFormTarget>();
  return async (scope, definitionUrl, definitionVersion) => {
    if (input.pinnedScope !== undefined && scope !== input.pinnedScope) {
      throw new Error('Form target resolution refused outside pinned scope');
    }
    const cacheKey = `${scope}\0${definitionUrl}\0${definitionVersion ?? ''}`;
    const cached = cache.get(cacheKey);
    if (cached) return cached;
    const formId = input.formIdResolver(definitionUrl, definitionVersion);
    const scopeKey = resolveScopeKeyFor(scope, input.scopeKeys, input.defaultScopeKey);
    if (
      scopeKey === undefined &&
      (input.pinnedScope !== undefined ||
        (input.scopeKeys !== undefined && Object.keys(input.scopeKeys).length > 0))
    ) {
      throw new Error(`Scope "${scope}" is outside the configured scope boundary`);
    }
    const accessTokenInput = input.accessToken;
    const token =
      typeof accessTokenInput === 'function' ? () => accessTokenInput(scope) : accessTokenInput;
    const client = new HttpClient({
      baseUrl: input.baseUrl,
      scopeKey,
      accessToken: token,
      fetchImpl: input.fetchImpl,
    });
    const payload = await client.getJson<unknown>(`/runtime/forms/${encodeURIComponent(formId)}`);
    if (
      !isRecord(payload) ||
      typeof payload.form_id !== 'string' ||
      typeof payload.form_version_id !== 'string' ||
      !payload.form_version_id.trim()
    ) {
      throw new Error(`Published form target unavailable for ${definitionUrl}`);
    }
    const target: ResolvedFormTarget = {
      formId: payload.form_id,
      formVersionId: payload.form_version_id,
    };
    cache.set(cacheKey, target);
    return target;
  };
}

export interface MultiSpaceHostedSurfaceConfig
  extends Omit<HostedSurfaceRuntimeConfig, 'scope' | 'defaultScopeKey' | 'pinScope'> {
  readonly grantedSpacesPort?: GrantedSpacesPort;
  /** Optional initial scope requested from the URL; admitted only if granted. */
  readonly initialScopeId?: string;
}

export interface MultiSpaceHostedSurfaceRuntime {
  readonly spaces: GrantedSpacesHostBinding;
  /**
   * Returns a strictly single-scope `HostedSurfaceRuntime` bound exclusively to
   * one granted space, or `undefined` if `scopeId` is not granted.
   */
  readonly runtimeForSpace: (scopeId: string) => HostedSurfaceRuntime | undefined;
  /**
   * Returns the `HostedSurfaceRuntime` for the currently active granted space.
   */
  readonly activeRuntime: () => HostedSurfaceRuntime | undefined;
  /**
   * Runs independent per-space scoped reads across all granted spaces using each
   * space's isolated `HostedSurfaceRuntime`.
   */
  readonly readEachGrantedSpace: <T>(
    reader: (space: GrantedSpace, runtime: HostedSurfaceRuntime) => Promise<T>,
  ) => Promise<ReadonlyMap<string, { readonly space: GrantedSpace; readonly value: T }>>;
}

/**
 * Multi-space hosted Surface runtime (fs-1jd0): enumerates granted spaces via `GET /spaces`,
 * constructs an isolated single-scope `HostedSurfaceRuntime` per granted `scopeId`
 * (never crossing scope and refusing ungranted spaces), evicts revoked cached runtimes on
 * refresh, and preserves active scope across workspace navigation.
 */
export function createMultiSpaceHostedSurfaceRuntime(
  config: MultiSpaceHostedSurfaceConfig,
): MultiSpaceHostedSurfaceRuntime {
  const grantedSpacesPort =
    config.grantedSpacesPort ??
    new HttpGrantedSpacesAdapter({
      baseUrl: config.baseUrl,
      ...(config.accessToken !== undefined
        ? {
            accessToken:
              typeof config.accessToken === 'function'
                ? () =>
                    (
                      config.accessToken as (
                        scope?: string,
                      ) => Promise<string | undefined> | string | undefined
                    )()
                : config.accessToken,
          }
        : {}),
      ...(config.fetchImpl ? { fetchImpl: config.fetchImpl } : {}),
    });

  const rawSpaces = createGrantedSpacesHostBinding({
    port: grantedSpacesPort,
    initialScopeId: config.initialScopeId,
  });

  const runtimesByScope = new Map<string, HostedSurfaceRuntime>();

  function getOrCreateRuntime(space: GrantedSpace): HostedSurfaceRuntime {
    const existing = runtimesByScope.get(space.scopeId);
    if (existing) return existing;
    const mappedScopeKey =
      config.scopeKeys?.[space.scopeId] ??
      (/^[0-9a-f]{64}$/.test(space.scopeId) ? parseScopeKey(space.scopeId) : undefined);
    const singleScopeKeys: Record<string, ScopeKey> | undefined = mappedScopeKey
      ? { [space.scopeId]: mappedScopeKey }
      : undefined;
    const runtime = createHostedSurfaceRuntime({
      baseUrl: config.baseUrl,
      scope: space.scopeId,
      pinScope: true,
      ...(singleScopeKeys ? { scopeKeys: singleScopeKeys, defaultScopeKey: mappedScopeKey } : {}),
      ...(config.accessToken !== undefined ? { accessToken: config.accessToken } : {}),
      ...(config.fetchImpl ? { fetchImpl: config.fetchImpl } : {}),
      ...(config.resolveForm ? { resolveForm: config.resolveForm } : {}),
      ...(config.formIdResolver ? { formIdResolver: config.formIdResolver } : {}),
      ...(config.definitions ? { definitions: config.definitions } : {}),
      ...(config.author ? { author: config.author } : {}),
      ...(config.baseDataSourceLoader ? { baseDataSourceLoader: config.baseDataSourceLoader } : {}),
      ...(config.widgetActionExecutor ? { widgetActionExecutor: config.widgetActionExecutor } : {}),
      ...(config.includeFilings !== undefined ? { includeFilings: config.includeFilings } : {}),
      ...(config.bundle ? { bundle: config.bundle } : {}),
      ...(config.wosBaseUrl ? { wosBaseUrl: config.wosBaseUrl } : {}),
      ...(config.wosAccessToken !== undefined ? { wosAccessToken: config.wosAccessToken } : {}),
      ...(config.wosFetchImpl ? { wosFetchImpl: config.wosFetchImpl } : {}),
      ...(config.extensionFunctions !== undefined
        ? { extensionFunctions: config.extensionFunctions }
        : {}),
      ...(config.extensionConstraints !== undefined
        ? { extensionConstraints: config.extensionConstraints }
        : {}),
    });
    runtimesByScope.set(space.scopeId, runtime);
    return runtime;
  }

  const spaces: GrantedSpacesHostBinding = {
    ...rawSpaces,
    async load(signal?: AbortSignal) {
      const result = await rawSpaces.load(signal);
      for (const cachedScope of Array.from(runtimesByScope.keys())) {
        if (!rawSpaces.isGranted(cachedScope)) {
          runtimesByScope.delete(cachedScope);
        }
      }
      return result;
    },
  };

  return {
    spaces,
    runtimeForSpace(scopeId: string): HostedSurfaceRuntime | undefined {
      const space = spaces.getGrantedSpaces().find((s) => s.scopeId === scopeId);
      if (!space) return undefined;
      return getOrCreateRuntime(space);
    },
    activeRuntime(): HostedSurfaceRuntime | undefined {
      const active = spaces.getActiveSpace();
      return active ? getOrCreateRuntime(active) : undefined;
    },
    readEachGrantedSpace<T>(
      reader: (space: GrantedSpace, runtime: HostedSurfaceRuntime) => Promise<T>,
    ) {
      return spaces.readAllGrantedSpaces((space) => reader(space, getOrCreateRuntime(space)));
    },
  };
}
