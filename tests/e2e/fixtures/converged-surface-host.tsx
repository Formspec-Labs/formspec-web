import { useMemo } from 'react';
import { createRoot } from 'react-dom/client';
import {
  dereferenceBundleExport,
  filingAction,
  flattenRegistryEntries,
  type BundleExport,
  type DataSourceAuthorizer,
  type DataSourceLoader,
  type DataSourceLoadRequest,
  type DataSourceLoadResult,
  type DraftKey,
  type DraftLoadResult,
  type DraftSaveInput,
  type DraftSaveResult,
  type FilingLoadResult,
  type MatchedFilingObservation,
} from '@formspec-org/surface';
import {
  starterWidgetModule,
  type DraftActionInvoker,
  type ResponseReviewOptions,
  type SurfaceHostAdapters,
} from '@formspec-org/surface-react';
import '@formspec-org/surface-react/formspec-surface.css';
import {
  initFormspecEngine,
  initFormspecEngineTools,
  invokeResponseActionAsync,
  resolveResponseAction,
  resolveResponseActionValidationTuple,
} from '@formspec-org/engine';
import {
  canonicalJsonBytes,
  canonicalResponseHandoffBytes,
  parseJsonExact,
} from '@formspec-org/integrity-canonical';
import type { EffectRequest, FormDefinition, FormResponse, Sha256Digest } from '@formspec-org/types';
import { HostedSurfaceApp } from '../../../src/app/HostedSurfaceApp.tsx';
import { createHostedSurfaceRuntime } from '../../../src/composition/hosted-surface.ts';
import { createSigningDataSourcePayloadValidator } from '../../../src/adapters/schema/index.ts';
import { extractJsonObjectMember } from '../../../src/adapters/http/draft-port.ts';
import type { FetchLike } from '../../../src/adapters/http/http-client.ts';
import { parseScopeKey } from '../../../src/shared/scope-key.ts';

export interface ConvergedHostConfig {
  readonly role: 'respondent' | 'reviewer';
  readonly bundle: BundleExport;
  readonly sourceUrl: string;
  readonly wosUrl: string;
  readonly scopeKey: string;
  readonly accessToken: string;
  readonly formId: string;
  readonly formVersionId?: string;
  readonly actorId: string;
  readonly actorName?: string;
  readonly responseId?: string;
  readonly responseHash?: string;
  readonly caseId?: string;
  readonly taskId?: string;
  readonly handoffId?: string;
  readonly responseHashOverride?: string;
  readonly expectedDefinitionUrl?: string;
  readonly expectedDefinitionVersion?: string;
  readonly initialLocale?: string;
  readonly allowReviseFiled?: boolean;
  readonly signing?: {
    readonly issuer: string;
    readonly content: Record<string, unknown>;
    readonly documentHash: string;
    readonly actorRef: string;
  };
}

declare global {
  interface Window {
    __CONVERGED_HOST_CONFIG__?: ConvergedHostConfig;
    __CONVERGED_HOST_LAST_RECEIPT__?: unknown;
    __CONVERGED_HOST_LAST_TASK_RESULT__?: unknown;
    __CONVERGED_HOST_DIAGNOSTICS__?: unknown[];
    __CONVERGED_HOST_ACTION_ERRORS__?: string[];
  }
}

function readConfig(): ConvergedHostConfig {
  const cfg = window.__CONVERGED_HOST_CONFIG__;
  if (!cfg) {
    throw new Error('window.__CONVERGED_HOST_CONFIG__ is required before mounting.');
  }
  return cfg;
}

function buildAuthHeaders(cfg: ConvergedHostConfig, initHeaders?: HeadersInit): Headers {
  const headers = new Headers(initHeaders);
  if (!headers.has('authorization') && cfg.accessToken) {
    headers.set('authorization', `Bearer ${cfg.accessToken}`);
  }
  if (!headers.has('x-stack-scope-key') && cfg.scopeKey) {
    headers.set('x-stack-scope-key', cfg.scopeKey);
  }
  return headers;
}

async function readErrorMessage(response: Response): Promise<string> {
  const text = await response.text();
  try {
    const parsed = JSON.parse(text) as Record<string, unknown>;
    if (typeof parsed.detail === 'string' && parsed.detail.length > 0) return parsed.detail;
    if (typeof parsed.message === 'string' && parsed.message.length > 0) return parsed.message;
    if (typeof parsed.title === 'string' && parsed.title.length > 0) return parsed.title;
    if (typeof parsed.error === 'string' && parsed.error.length > 0) return parsed.error;
  } catch {
    // Non-JSON body falls through to raw text.
  }
  return text || `HTTP ${response.status}`;
}

function buildPresentationFields(
  definition: FormDefinition,
): Record<string, { label: string; options?: Array<{ value: string; label: string }> }> {
  const fields: Record<
    string,
    { label: string; options?: Array<{ value: string; label: string }> }
  > = {};
  const visit = (items: readonly unknown[] | undefined, prefix: string): void => {
    if (!items) return;
    for (const raw of items) {
      if (!raw || typeof raw !== 'object') continue;
      const item = raw as Record<string, unknown>;
      const key = typeof item.key === 'string' ? item.key : undefined;
      if (!key) continue;
      const path = prefix ? `${prefix}.${key}` : key;
      const label = typeof item.label === 'string' ? item.label : key;
      const entry: { label: string; options?: Array<{ value: string; label: string }> } = {
        label,
      };
      if (Array.isArray(item.options)) {
        const opts: Array<{ value: string; label: string }> = [];
        for (const opt of item.options) {
          if (opt && typeof opt === 'object') {
            const rec = opt as Record<string, unknown>;
            if (
              typeof rec.value === 'string' &&
              rec.value.length > 0 &&
              typeof rec.label === 'string' &&
              rec.label.length > 0
            ) {
              opts.push({ value: rec.value, label: rec.label });
            }
          }
        }
        if (opts.length > 0) entry.options = opts;
      }
      fields[path] = entry;
      if (Array.isArray(item.children)) {
        visit(item.children, path);
      }
    }
  };
  visit((definition as unknown as { items?: readonly unknown[] }).items, '');
  return fields;
}

function sha256HexOnly(digest: string): string {
  return digest.startsWith('sha256:') ? digest.slice('sha256:'.length) : digest;
}

function omitUndefinedFields(value: unknown): unknown {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  const isRawJson =
    'isRawJSON' in JSON && typeof JSON.isRawJSON === 'function' ? JSON.isRawJSON : undefined;
  if (isRawJson?.(value)) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => (item === undefined ? null : omitUndefinedFields(item)));
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (v !== undefined) {
      out[k] = omitUndefinedFields(v);
    }
  }
  return out;
}

function encodeCanonicalJson(value: unknown): string {
  return new TextDecoder().decode(canonicalJsonBytes(omitUndefinedFields(value)));
}

async function computeSha256Hex(response: unknown): Promise<string> {
  const bytes = canonicalResponseHandoffBytes(response);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const hashBuffer = await crypto.subtle.digest('SHA-256', copy.buffer);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function ConvergedHostApp({ config }: { readonly config: ConvergedHostConfig }) {
  const hostFetch: FetchLike = useMemo(
    () => (input, init) => {
      const nextInit: RequestInit = {
        ...init,
        headers: buildAuthHeaders(config, init?.headers),
      };
      return window.fetch(input, nextInit);
    },
    [config],
  );

  const resolvedBundle = useMemo(() => dereferenceBundleExport(config.bundle), [config.bundle]);

  const resolvedScopeKey = useMemo(() => parseScopeKey(config.scopeKey), [config.scopeKey]);

  const runtime = useMemo(
    () =>
      createHostedSurfaceRuntime({
        baseUrl: config.sourceUrl,
        scope: config.scopeKey,
        scopeKeys: { [config.scopeKey]: resolvedScopeKey },
        defaultScopeKey: resolvedScopeKey,
        accessToken: config.accessToken,
        fetchImpl: hostFetch,
        formIdResolver: (formUrl) =>
          resolvedBundle.definitions.has(formUrl) || formUrl === config.expectedDefinitionUrl
            ? config.formId
            : formUrl,
        definitions: resolvedBundle.definitions,
        author: {
          id: config.actorId,
          ...(config.actorName ? { name: config.actorName } : {}),
        },
        includeFilings: true,
      }),
    [config, hostFetch, resolvedBundle, resolvedScopeKey],
  );

  const adapterOverrides = useMemo<Partial<SurfaceHostAdapters>>(() => {
    const { entries } = flattenRegistryEntries(resolvedBundle.registries);
    const manifestModuleIds = (resolvedBundle.manifest.modules ?? [])
      .map((m) => m.id)
      .filter((id): id is string => typeof id === 'string' && id.length > 0);
    const moduleIds = [
      ...new Set([
        ...manifestModuleIds,
        ...entries
          .map((entry) => entry.moduleId)
          .filter((id): id is string => typeof id === 'string' && id.length > 0),
      ]),
    ];
    const reviewOptions: ResponseReviewOptions = {
      canonicalResponseHandoffBytes,
    };
    const widgetModules = moduleIds.map((id) =>
      starterWidgetModule(id, { responseReview: reviewOptions }),
    );

    const reviewerDrafts = new Map<
      string,
      { revision: number; snapshotJson: string; responseJson: string }
    >();
    const baseDraftStorage = runtime.adapters.draftStorage;
    const basePort = baseDraftStorage?.port;
    const readSummaries = runtime.adapters.readSummaries ?? basePort?.readSummaries.bind(basePort);
    const wrappedDraftStorage = baseDraftStorage && basePort
      ? config.role === 'reviewer'
        ? {
            ...baseDraftStorage,
            port: {
              ...basePort,
              async readSummaries() {
                return new Map();
              },
              async load(
                key: DraftKey,
                definitionVersion: string,
                signal?: AbortSignal,
              ): Promise<DraftLoadResult> {
                if (!config.taskId) {
                  return { status: 'absent' };
                }
                const taskRes = await hostFetch(
                  `${config.wosUrl}/api/v1/tasks/${encodeURIComponent(config.taskId)}`,
                  { signal },
                );
                if (taskRes.status === 401 || taskRes.status === 403) {
                  return { status: 'denied' };
                }
                if (taskRes.status === 404) {
                  return { status: 'absent' };
                }
                if (!taskRes.ok) {
                  return { status: 'unavailable' };
                }
                const taskText = await taskRes.text();
                const task = parseJsonExact(taskText) as {
                  draftResponse?: Record<string, unknown>;
                  definitionVersion?: string;
                  taskRevision?: string;
                };
                if (!task.draftResponse) {
                  const buffered = reviewerDrafts.get(key.definitionUrl);
                  if (!buffered) {
                    return { status: 'absent' };
                  }
                  return {
                    status: 'loaded',
                    draft: {
                      revision: String(buffered.revision),
                      snapshotJson: buffered.snapshotJson,
                      responseJson: buffered.responseJson,
                      pins: {},
                    },
                  };
                }
                const resolvedDefVer = task.definitionVersion ?? definitionVersion;
                const draftResponseJson =
                  extractJsonObjectMember(taskText, 'draftResponse') ??
                  encodeCanonicalJson(task.draftResponse);
                return {
                  status: 'loaded',
                  draft: {
                    revision: task.taskRevision ?? '1',
                    snapshotJson: encodeCanonicalJson({
                      definitionUrl:
                        typeof task.draftResponse.definitionUrl === 'string'
                          ? task.draftResponse.definitionUrl
                          : key.definitionUrl,
                      definitionVersion: resolvedDefVer,
                      data: task.draftResponse.data ?? {},
                    }),
                    responseJson: draftResponseJson,
                    pins: {},
                  },
                };
              },
              async save(input: DraftSaveInput): Promise<DraftSaveResult> {
                if (!config.taskId) {
                  return { status: 'unavailable' };
                }
                // Governed Postgres WOS tasks own transactions on `POST /tasks/{id}/response`
                // and intentionally reject legacy `/draft` owned-command replay (`501`).
                // Buffer local editing state deterministically in the browser host while
                // real submission still hits live `POST /api/v1/tasks/{taskId}/response`.
                const prev = reviewerDrafts.get(input.key.definitionUrl);
                const nextRevision = (prev?.revision ?? 0) + 1;
                reviewerDrafts.set(input.key.definitionUrl, {
                  revision: nextRevision,
                  snapshotJson: input.snapshotJson,
                  responseJson: input.responseJson,
                });
                return {
                  status: 'saved',
                  revision: String(nextRevision),
                };
              },
              async loadFiling(): Promise<FilingLoadResult> {
                return { status: 'absent' };
              },
            },
          }
        : {
            ...baseDraftStorage,
            port: {
              ...basePort,
            async load(key: DraftKey, definitionVersion: string, signal?: AbortSignal) {
              const res = await basePort.load(key, definitionVersion, signal);
              if (res.status !== 'loaded' && res.status !== 'absent' && res.status !== 'initialized') {
                console.error('[converged-host port.load]', JSON.stringify({ key, definitionVersion, res }));
              }
              return res;
            },
            async save(input: DraftSaveInput) {
              const res = await basePort.save(input);
              if (res.status !== 'saved') {
                console.error('[converged-host port.save]', JSON.stringify({ key: input.key, expectedRevision: input.expectedRevision, res }));
              }
              return res;
            },
            async loadFiling(
              key: DraftKey,
              definitionVersion: string,
              signal?: AbortSignal,
            ): Promise<FilingLoadResult> {
              if (!readSummaries) {
                return { status: 'absent' };
              }
              const statuses = await readSummaries(
                [
                  {
                    key: 'filing-lookup',
                    definitionUrl: key.definitionUrl,
                    definitionVersion,
                    ...(key.subject ? { subject: key.subject } : {}),
                    sections: [],
                  },
                ],
                { previewScope: undefined, signal: signal ?? new AbortController().signal },
              );
              const obs = statuses.get('filing-lookup');
              const filing = obs?.filing;
              if (!filing || filing.status === 'denied') {
                return filing?.status === 'denied' ? { status: 'denied' } : { status: 'absent' };
              }
              if (!('receiptRef' in filing)) {
                return { status: 'absent' };
              }
              const exactRes = await hostFetch(`${config.sourceUrl}/responses/exact-read`, {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({
                  responseId: filing.receiptRef,
                  responseHash: filing.responseHash,
                }),
                signal,
              });
              if (exactRes.status === 403 || exactRes.status === 401) {
                return { status: 'denied' };
              }
              if (!exactRes.ok) {
                return { status: 'unavailable' };
              }
              const exactText = await exactRes.text();
              const exactJson = parseJsonExact(exactText) as {
                canonicalResponse?: unknown;
                responseHash?: string;
                definitionVersion?: string;
              };
              const canonicalResponseSlice = extractJsonObjectMember(exactText, 'canonicalResponse');
              if (!exactJson.canonicalResponse || !canonicalResponseSlice) {
                return { status: 'unavailable' };
              }
              const loadedObservation: Extract<MatchedFilingObservation, { receiptRef: string }> = {
                status: filing.status,
                receiptRef: filing.receiptRef,
                responseHash: (exactJson.responseHash ?? filing.responseHash) as Sha256Digest,
                review: filing.review,
                comments: filing.comments,
                ...(filing.progress ? { progress: filing.progress } : {}),
              };
              return {
                status: 'loaded',
                filing: {
                  responseJson: canonicalResponseSlice,
                  definitionVersion: exactJson.definitionVersion ?? definitionVersion,
                  observation: loadedObservation,
                },
              };
            },
          },
        }
      : baseDraftStorage;

    const definitionActionInvoker: DraftActionInvoker = async (input) => {
      const { document, actionRef, nodeId, invocationContext, ports, draftFence } = input;
      const resolution = resolveResponseAction(document, actionRef, nodeId);
      const { action } = resolution;
      const kind = filingAction(document, action);
      const invocationId = invocationContext?.invocationId ?? crypto.randomUUID();
      const resolveIdempotencyKey =
        ports.resolveIdempotencyKey ??
        ((_effect: EffectRequest, _action: unknown, context: { effectIndex: number }) =>
          `${invocationId}:${context.effectIndex}`);

      // Reviewer / WOS task completion action (uses requestRef: submit-task-response in workflow bundle)
      if (config.role === 'reviewer') {
        const reviewerPorts = {
          ...ports,
          resolveIdempotencyKey,
          dispatchHostEvent: () => {},
          dispatchEffect: async (
            effect: EffectRequest,
            detail: { response: FormResponse },
            _action: unknown,
            context?: { idempotencyKey?: string },
          ) => {
            if (!config.taskId) {
              return { type: effect.type, status: 'failed' as const, error: 'Missing taskId' };
            }
            const idempotencyKey = context?.idempotencyKey ?? invocationId;
            const res = await hostFetch(
              `${config.wosUrl}/api/v1/tasks/${encodeURIComponent(config.taskId)}/response`,
              {
                method: 'POST',
                headers: {
                  'content-type': 'application/json',
                  'idempotency-key': idempotencyKey,
                },
                body: JSON.stringify({
                  definitionUrl: detail.response.definitionUrl,
                  definitionVersion: detail.response.definitionVersion,
                  response: detail.response,
                }),
              },
            );
            if (!res.ok) {
              const err = await readErrorMessage(res);
              window.__CONVERGED_HOST_ACTION_ERRORS__ = [
                ...(window.__CONVERGED_HOST_ACTION_ERRORS__ ?? []),
                err,
              ];
              return { type: effect.type, status: 'failed' as const, error: err };
            }
            window.__CONVERGED_HOST_LAST_TASK_RESULT__ = await res.json();
            return { type: effect.type, status: 'succeeded' as const };
          },
        };
        return invokeResponseActionAsync(document, actionRef, reviewerPorts, nodeId, invocationContext);
      }

      if (kind !== 'sign' && kind !== 'submit') {
        return invokeResponseActionAsync(
          document,
          actionRef,
          { ...ports, resolveIdempotencyKey },
          nodeId,
          invocationContext,
        );
      }

      const localPorts = {
        ...ports,
        resolveIdempotencyKey,
        dispatchHostEvent: () => {},
        dispatchEffect: (effect: EffectRequest) => ({ type: effect.type, status: 'succeeded' as const }),
      };
      const invocation = await invokeResponseActionAsync(
        document,
        actionRef,
        localPorts,
        nodeId,
        invocationContext,
      );
      if (invocation.status !== 'completed' || !invocation.detail) {
        return invocation;
      }
      if (!draftFence) {
        return {
          ...invocation,
          status: 'failed',
          failureReason: 'Filing actions require a committed draft revision.',
        };
      }

      const colon = draftFence.revision.lastIndexOf(':');
      if (colon <= 0) {
        return {
          ...invocation,
          status: 'failed',
          failureReason: `Malformed draft revision: ${draftFence.revision}`,
        };
      }
      const draftId = draftFence.revision.slice(0, colon);
      const draftVersion = Number(draftFence.revision.slice(colon + 1));
      const baseResponse = parseJsonExact(draftFence.responseJson) as Record<string, unknown>;

      if (kind === 'sign') {
        let signDraftVersion = draftVersion;
        let signCanonicalResponseJson: string | undefined;
        if (config.signing) {
          const currentRes = await hostFetch(`${config.sourceUrl}/drafts/${encodeURIComponent(draftId)}`);
          if (!currentRes.ok) {
            const err = await readErrorMessage(currentRes);
            return {
              ...invocation,
              status: 'failed',
              failureReason: `Failed to reload draft before signing: ${err}`,
            };
          }
          const currentText = await currentRes.text();
          const currentView = parseJsonExact(currentText) as {
            draft_version: number;
            draft_state: unknown;
            draft_snapshot?: unknown;
            canonical_response: Record<string, unknown> | null;
          };
          const currentResponse = currentView.canonical_response ?? baseResponse;
          const actionResponse = invocation.detail.response as unknown as Record<string, unknown>;
          const preparedVersion = currentView.draft_version + 1;
          const { explanations: _discardOldExplanations, ...currentWithoutExplanations } = currentResponse;
          const preparedCandidate = {
            ...currentWithoutExplanations,
            ...actionResponse,
            status: 'completed',
            displayedLocale:
              actionResponse.displayedLocale ??
              currentResponse.displayedLocale ?? { locale: 'en', version: '1.0' },
            extensions: {
              ...((currentResponse.extensions as Record<string, unknown> | undefined) ?? {}),
              ...((actionResponse.extensions as Record<string, unknown> | undefined) ?? {}),
              'x-formspec-signing-content': {
                version: '1.0',
                issuer: config.signing.issuer,
                draftId,
                draftVersion: preparedVersion,
                actorRef: config.signing.actorRef,
                signerName: config.actorName ?? config.actorId,
                signedAt: new Date().toISOString(),
                consentAccepted: true,
                content: config.signing.content,
                documentHash: config.signing.documentHash,
                documentHashAlgorithm: 'sha-256',
              },
            },
          };
          const patchRes = await hostFetch(`${config.sourceUrl}/drafts/${encodeURIComponent(draftId)}`, {
            method: 'PATCH',
            headers: { 'content-type': 'application/json' },
            body: encodeCanonicalJson({
              draft_state: currentView.draft_state,
              ...(currentView.draft_snapshot !== undefined
                ? { draft_snapshot: currentView.draft_snapshot }
                : {}),
              draftFence: { revision: currentView.draft_version },
              canonical_response: preparedCandidate,
            }),
          });
          if (!patchRes.ok) {
            const err = await readErrorMessage(patchRes);
            window.__CONVERGED_HOST_ACTION_ERRORS__ = [
              ...(window.__CONVERGED_HOST_ACTION_ERRORS__ ?? []),
              `prepare-sign:${patchRes.status}:${err}`,
            ];
            return {
              ...invocation,
              status: 'failed',
              failureReason: err,
            };
          }
          const patchedText = await patchRes.text();
          const patchedView = parseJsonExact(patchedText) as {
            draft_version: number;
            canonical_response: Record<string, unknown>;
          };
          signDraftVersion = patchedView.draft_version;
          signCanonicalResponseJson =
            extractJsonObjectMember(patchedText, 'canonical_response') ??
            encodeCanonicalJson(patchedView.canonical_response);
        } else {
          signCanonicalResponseJson = draftFence.responseJson;
        }
        const signRes = await hostFetch(`${config.sourceUrl}/drafts/${encodeURIComponent(draftId)}/sign`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'idempotency-key': invocationId,
          },
          body: `{"draft_version":${signDraftVersion},"draftFence":{"revision":${signDraftVersion}},"canonical_response":${signCanonicalResponseJson}}`,
        });
        if (!signRes.ok) {
          const err = await readErrorMessage(signRes);
          console.error('[sign failed]', signRes.status, err, 'sent=', signCanonicalResponseJson);
          window.__CONVERGED_HOST_ACTION_ERRORS__ = [
            ...(window.__CONVERGED_HOST_ACTION_ERRORS__ ?? []),
            `sign:${signRes.status}:${err}`,
          ];
          return {
            status: 'failed',
            resolution,
            validationTuple: action ? resolveResponseActionValidationTuple(action) : { profile: 'on-submit', blocking: 'block-on-error', persistence: 'complete-response' },
            detail: null,
            effectTrace: invocation.effectTrace,
            failureReason: err,
          };
        }
        const signedView = parseJsonExact(await signRes.text()) as {
          draft_id: string;
          draft_version: number;
          canonical_response: FormResponse;
        };
        return {
          invocation: {
            ...invocation,
            detail: {
              ...invocation.detail,
              response: signedView.canonical_response,
            },
          },
          committedDraftRevision: `${draftId}:${signedView.draft_version}`,
        };
      }

      const hasSignatures =
        Array.isArray(baseResponse.authoredSignatures) && baseResponse.authoredSignatures.length > 0;
      const targetDef = resolvedBundle.definitions.get(draftFence.key.definitionUrl);
      const signingConfigured = Boolean(
        (targetDef?.extensions as Record<string, unknown> | undefined)?.['x-formspec-signing-content'],
      );
      const submitCandidateJson =
        hasSignatures || baseResponse.status === 'completed'
          ? draftFence.responseJson
          : encodeCanonicalJson({
              ...baseResponse,
              status: 'completed',
              data: invocation.detail.response.data,
              ...(baseResponse.explanations
                ? { explanations: baseResponse.explanations }
                : invocation.detail.response.explanations
                  ? { explanations: invocation.detail.response.explanations }
                  : {}),
            });
      const submitRes = await hostFetch(`${config.sourceUrl}/drafts/${encodeURIComponent(draftId)}/submit`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'idempotency-key': invocationId,
        },
        body: `{"expected_draft_version":${draftVersion},"canonical_response":${submitCandidateJson}${(hasSignatures || signingConfigured || Boolean(config.signing)) ? ',"signing_requested":true' : ''}}`,
      });
      if (!submitRes.ok) {
        const err = await readErrorMessage(submitRes);
        window.__CONVERGED_HOST_ACTION_ERRORS__ = [
          ...(window.__CONVERGED_HOST_ACTION_ERRORS__ ?? []),
          `submit:${submitRes.status}:${err}`,
        ];
        return {
          ...invocation,
          status: 'failed',
          failureReason: err,
        };
      }
      const submitted = (await submitRes.json()) as {
        response_id: string;
        response_hash: string;
        status: string;
      };
      const receiptRes = await hostFetch(
        `${config.sourceUrl}/responses/${encodeURIComponent(submitted.response_id)}/receipt`,
      );
      if (!receiptRes.ok) {
        const err = await readErrorMessage(receiptRes);
        return {
          ...invocation,
          status: 'failed',
          failureReason: `Receipt check failed: ${err}`,
        };
      }
      const receipt = await receiptRes.json();
      window.__CONVERGED_HOST_LAST_RECEIPT__ = { submitted, receipt };
      return {
        invocation: {
          ...invocation,
          detail: {
            ...invocation.detail,
            response: baseResponse as unknown as FormResponse,
            previewFiling: {
              receiptRef: submitted.response_id,
              label: 'Submitted',
            },
          },
        },
      };
    };

    const authorizeDataSource: DataSourceAuthorizer = async (request) => {
      const sourceId = request.descriptor.source.id;
      if (sourceId.startsWith('host:')) {
        if (config.role !== 'reviewer' || !config.caseId || !config.responseId || !config.accessToken) {
          return { status: 'refused', reason: 'Reviewer authorization context required for host: source.' };
        }
        return { status: 'authorized' };
      }
      if (runtime.adapters.authorizeDataSource) {
        return runtime.adapters.authorizeDataSource(request);
      }
      return { status: 'authorized' };
    };

    let cachedExactRead: Promise<{
      response: FormResponse;
      responseHash: string;
      definition: FormDefinition;
    }> | undefined;

    const loadExactReviewerRecord = (): Promise<{
      response: FormResponse;
      responseHash: string;
      definition: FormDefinition;
    }> => {
      if (cachedExactRead) return cachedExactRead;
      cachedExactRead = (async () => {
        if (!config.caseId || !config.responseId) {
          throw new Error('Reviewer host: data sources require caseId and responseId.');
        }
        const requestedHash = config.responseHashOverride ?? config.responseHash ?? '';
        const pinnedRes = await hostFetch(
          `${config.wosUrl}/api/v1/cases/${encodeURIComponent(config.caseId)}/pinned-records/read`,
          {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              responseId: config.responseId,
              responseHash: requestedHash,
              ...(config.expectedDefinitionUrl ? { expectedDefinitionUrl: config.expectedDefinitionUrl } : {}),
              ...(config.expectedDefinitionVersion ? { expectedDefinitionVersion: config.expectedDefinitionVersion } : {}),
            }),
          },
        );
        if (!pinnedRes.ok) {
          throw new Error(`pinned-records/read failed (${pinnedRes.status}): ${await readErrorMessage(pinnedRes)}`);
        }
        const pinnedJson = parseJsonExact(await pinnedRes.text()) as {
          canonicalResponse?: FormResponse;
          responseHash?: string;
        };

        const exactRes = await hostFetch(`${config.sourceUrl}/responses/exact-read`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            responseId: config.responseId,
            responseHash: requestedHash,
            ...(config.expectedDefinitionUrl ? { expectedDefinitionUrl: config.expectedDefinitionUrl } : {}),
            ...(config.expectedDefinitionVersion ? { expectedDefinitionVersion: config.expectedDefinitionVersion } : {}),
          }),
        });
        if (!exactRes.ok) {
          throw new Error(`responses/exact-read failed (${exactRes.status}): ${await readErrorMessage(exactRes)}`);
        }
        const exactJson = parseJsonExact(await exactRes.text()) as {
          canonicalResponse?: FormResponse;
          responseHash?: string;
        };

        const formRes = await hostFetch(
          `${config.sourceUrl}/runtime/forms/${encodeURIComponent(config.formId)}`,
        );
        if (!formRes.ok) {
          throw new Error(`runtime/forms/{id} failed (${formRes.status}): ${await readErrorMessage(formRes)}`);
        }
        const formJson = (await formRes.json()) as {
          definition?: FormDefinition;
          versions?: Array<{ form_version_id?: string; definition?: FormDefinition }>;
          latest_definition?: FormDefinition;
        };

        const response = exactJson.canonicalResponse ?? pinnedJson.canonicalResponse;
        if (!response) {
          throw new Error('Exact filed response missing from backend reply.');
        }
        const definition =
          formJson.definition ??
          formJson.versions?.find((v) =>
            v.definition?.url === response.definitionUrl &&
            v.definition?.version === response.definitionVersion,
          )?.definition ??
          formJson.latest_definition;
        if (!definition) {
          throw new Error(`Exact filed definition not found for form ${config.formId}.`);
        }

        const serverHash = exactJson.responseHash ?? pinnedJson.responseHash ?? '';
        const computedHex = await computeSha256Hex(response);
        const hashHex = config.responseHashOverride
          ? sha256HexOnly(config.responseHashOverride)
          : sha256HexOnly(serverHash || computedHex);
        return {
          response,
          responseHash: hashHex,
          definition,
        };
      })();
      return cachedExactRead;
    };

    const dataSourceLoader: DataSourceLoader = async (
      request: DataSourceLoadRequest,
    ): Promise<DataSourceLoadResult> => {
      const sourceId = request.descriptor.source.id;
      const catalogRef = request.descriptor.catalogRef;
      if (
        sourceId === 'host:exact-filed-definition' ||
        sourceId === 'host:exact-filed-response' ||
        sourceId === 'host:exact-filed-presentation'
      ) {
        try {
          const loaded = await loadExactReviewerRecord();
          if (sourceId === 'host:exact-filed-definition') {
            return {
              status: 'loaded',
              catalogRef,
              sourceRef: sourceId,
              freshness: 'fresh',
              value: loaded.definition,
            };
          }
          if (sourceId === 'host:exact-filed-response') {
            return {
              status: 'loaded',
              catalogRef,
              sourceRef: sourceId,
              freshness: 'fresh',
              value: loaded.response,
            };
          }
          return {
            status: 'loaded',
            catalogRef,
            sourceRef: sourceId,
            freshness: 'fresh',
            value: {
              responseHash: loaded.responseHash,
              definitionUrl: loaded.definition.url,
              definitionVersion: loaded.definition.version,
              locale: 'en',
              phase: 'accepted-record',
              fields: buildPresentationFields(loaded.definition),
              handoffId: config.handoffId ?? config.responseId ?? 'handoff-1',
            },
          };
        } catch (error) {
          return {
            status: 'unavailable',
            catalogRef,
            sourceRef: sourceId,
            reason: error instanceof Error ? error.message : String(error),
          };
        }
      }
      if (runtime.adapters.dataSourceLoader) {
        return runtime.adapters.dataSourceLoader(request);
      }
      return {
        status: 'unavailable',
        catalogRef,
        sourceRef: sourceId,
        reason: `No dataSourceLoader configured for ${sourceId}`,
      };
    };

    return {
      mode: 'hash',
      widgetModules,
      validateDataSourcePayload: createSigningDataSourcePayloadValidator(),
      draftStorage: wrappedDraftStorage,
      ...(config.role === 'reviewer' ? { readSummaries: async () => new Map() } : {}),
      definitionActionInvoker,
      authorizeDataSource,
      dataSourceLoader,
      ...(config.initialLocale ? { initialLocale: config.initialLocale } : {}),
      onDiagnostics: (diagnostics) => {
        window.__CONVERGED_HOST_DIAGNOSTICS__ = [...diagnostics];
      },
    };
  }, [config, hostFetch, resolvedBundle, runtime]);

  return <HostedSurfaceApp bundle={resolvedBundle} runtime={runtime} adapterOverrides={adapterOverrides} />;
}

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('#root element missing');
}
const config = readConfig();
void initFormspecEngine()
  .then(() => initFormspecEngineTools())
  .then(() => {
    createRoot(rootEl).render(<ConvergedHostApp config={config} />);
  });
