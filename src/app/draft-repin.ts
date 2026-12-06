import {
  createMappingEngine,
  initFormspecEngine,
  type MappingDiagnostic,
} from '@formspec-org/engine/render';
import type {
  DraftKey,
  DraftRecord,
  DraftRepinInput,
  DraftRepinResult,
} from '@formspec-org/surface';
import type {
  FormDefinition,
  MappingDocument,
  ResponseSelectionDelivery,
  ResponseSelectionOutcome,
  Sha256Digest,
} from '@formspec-org/types';
import { cloneJsonValue } from '../shared/exact-json.ts';
import {
  getFieldRefValue,
  parseFieldRefPath,
  setFieldRefValue,
} from '../shared/field-ref-path.ts';
import { isRecord } from '../shared/is-record.ts';

export interface NewerFilingUpdate {
  readonly instance: string;
  readonly label: string;
  readonly priorPin: ResponseSelectionDelivery;
  readonly newer: {
    readonly responseId: string;
    readonly responseHash: Sha256Digest;
  };
}

export interface RefillFieldCandidate {
  readonly fieldPath: string;
  readonly label: string;
  readonly currentValue: unknown;
  readonly proposedValue: unknown;
  readonly instance?: string;
}

export type PrefillMappingEvaluationResult =
  | {
      readonly status: 'ready';
      readonly candidates: readonly RefillFieldCandidate[];
      readonly mappedData: Readonly<Record<string, unknown>>;
    }
  | {
      readonly status: 'error';
      readonly diagnostics: readonly MappingDiagnostic[];
    };

export interface DraftVersionRepinRequest {
  readonly key: DraftKey;
  readonly storedVersion: string;
  readonly targetDefinitionVersion: string;
  readonly expectedRevision: string;
  readonly instances?: readonly DraftRepinInput['instances'][number][];
  readonly refillFields?: readonly string[];
  readonly refillValues?: Readonly<Record<string, unknown>>;
  readonly refreshOptionSnapshot?: boolean;
}

export interface DraftVersionRepinPort {
  repinDefinitionVersion(
    input: DraftVersionRepinRequest,
    signal?: AbortSignal,
  ): Promise<DraftRepinResult>;
}

function isRawJsonLeaf(value: unknown): boolean {
  const jsonWithRaw = JSON as { isRawJSON?: (input: unknown) => boolean };
  return typeof jsonWithRaw.isRawJSON === 'function' && jsonWithRaw.isRawJSON(value) === true;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return isRecord(value) && !isRawJsonLeaf(value);
}

function collectDefinitionLabels(
  items: FormDefinition['items'] | undefined,
  byKey: Map<string, string>,
  byPath: Map<string, string>,
  prefix = '',
): void {
  if (!Array.isArray(items)) return;
  for (const item of items) {
    if (!isPlainRecord(item)) continue;
    const key = typeof item.key === 'string' ? item.key : undefined;
    const label = typeof item.label === 'string' ? item.label : undefined;
    const nextPath = key ? (prefix ? `${prefix}.${key}` : key) : prefix;
    if (key && label) {
      byKey.set(key, label);
      byPath.set(nextPath, label);
    }
    if (Array.isArray(item.children)) {
      collectDefinitionLabels(
        item.children as FormDefinition['items'],
        byKey,
        byPath,
        nextPath,
      );
    }
  }
}

function resolveFieldLabel(definition: FormDefinition | undefined, fieldPath: string): string {
  if (!definition) return fieldPath;
  const byKey = new Map<string, string>();
  const byPath = new Map<string, string>();
  collectDefinitionLabels(definition.items, byKey, byPath);
  const direct = byPath.get(fieldPath);
  if (direct) return direct;
  const stripped = fieldPath.replace(/\[\d+\]/g, '');
  const strippedMatch = byPath.get(stripped);
  if (strippedMatch) return strippedMatch;
  const lastStringSegment = parseFieldRefPath(fieldPath)
    .filter((segment): segment is string => typeof segment === 'string')
    .at(-1);
  if (lastStringSegment) {
    const byKeyMatch = byKey.get(lastStringSegment);
    if (byKeyMatch) return byKeyMatch;
  }
  return fieldPath;
}

function collectMappedFieldLeaves(
  node: Readonly<Record<string, unknown>>,
  prefix: string,
  out: Array<{ readonly fieldPath: string; readonly value: unknown }>,
): void {
  for (const [key, value] of Object.entries(node)) {
    const nextPath = prefix ? `${prefix}.${key}` : key;
    if (isPlainRecord(value) && Object.keys(value).length > 0) {
      collectMappedFieldLeaves(value, nextPath, out);
    } else {
      out.push({ fieldPath: nextPath, value });
    }
  }
}

/**
 * Synchronously derives per-field refill candidates by executing an authored
 * prefill `MappingDocument` over an updated instance payload (requires runtime WASM ready;
 * call `evaluatePrefillMappingCandidates` when WASM initialization may still be pending).
 */
export function deriveRefillCandidatesFromMapping(input: {
  readonly mappingDocument: MappingDocument;
  readonly sourceValue: unknown;
  readonly currentData: Readonly<Record<string, unknown>>;
  readonly definition?: FormDefinition;
  readonly instance?: string;
}): PrefillMappingEvaluationResult {
  const sourceInput = (input.sourceValue ?? {}) as Parameters<
    ReturnType<typeof createMappingEngine>['forward']
  >[0];
  const result = createMappingEngine(input.mappingDocument).forward(sourceInput);
  if (result.diagnostics.length > 0) {
    return { status: 'error', diagnostics: result.diagnostics };
  }
  if (!isPlainRecord(result.output)) {
    return {
      status: 'error',
      diagnostics: [
        {
          ruleIndex: -1,
          errorCode: 'INVALID_DOCUMENT',
          message: 'Prefill mapping did not produce an object target payload',
        },
      ],
    };
  }
  const leaves: Array<{ readonly fieldPath: string; readonly value: unknown }> = [];
  collectMappedFieldLeaves(result.output, '', leaves);
  const candidates: RefillFieldCandidate[] = leaves.map((leaf) => ({
    fieldPath: leaf.fieldPath,
    label: resolveFieldLabel(input.definition, leaf.fieldPath),
    currentValue: getFieldRefValue(input.currentData, leaf.fieldPath),
    proposedValue: leaf.value,
    ...(input.instance !== undefined ? { instance: input.instance } : {}),
  }));
  return {
    status: 'ready',
    candidates,
    mappedData: result.output,
  };
}

/**
 * Ensures FormSpec engine WASM is initialized and executes the authored prefill
 * `MappingDocument` over an updated instance payload to compute per-field refill choices.
 */
export async function evaluatePrefillMappingCandidates(input: {
  readonly mappingDocument: MappingDocument;
  readonly sourceValue: unknown;
  readonly currentData: Readonly<Record<string, unknown>>;
  readonly definition?: FormDefinition;
  readonly instance?: string;
}): Promise<PrefillMappingEvaluationResult> {
  await initFormspecEngine();
  if (input.mappingDocument.sourceSchema !== undefined) {
    const { initFormspecEngineTools } = await import('@formspec-org/engine/init-formspec-engine');
    await initFormspecEngineTools();
  }
  return deriveRefillCandidatesFromMapping(input);
}

/**
 * Inspects selection outcomes against a draft's recorded `at-open` pins and returns
 * every instance for which a newer upstream filing is available while the draft retains
 * its opening pin.
 */
export function detectNewerFilingUpdates(
  outcomes: ReadonlyMap<string, ResponseSelectionOutcome>,
  pins: DraftRecord['pins'],
  instanceLabels?: Readonly<Record<string, string>>,
): NewerFilingUpdate[] {
  const updates: NewerFilingUpdate[] = [];
  for (const [instance, priorPin] of Object.entries(pins)) {
    if (!priorPin.pinned) continue;
    const outcome = outcomes.get(instance);
    if (!outcome || outcome.status !== 'available' || !outcome.newer) continue;
    updates.push({
      instance,
      label: instanceLabels?.[instance] ?? instance,
      priorPin,
      newer: {
        responseId: outcome.newer.responseId,
        responseHash: outcome.newer.responseHash,
      },
    });
  }
  return updates;
}

/**
 * Builds an explicit revision-checked `DraftRepinInput` applying refill ONLY to the
 * preparer-selected fields belonging to updated instances. Unselected fields are omitted
 * so existing answers stay untouched.
 */
export function buildDraftRepinInput(input: {
  readonly key: DraftKey;
  readonly definitionVersion: string;
  readonly expectedRevision: string;
  readonly updates: readonly NewerFilingUpdate[];
  readonly candidates: readonly RefillFieldCandidate[];
  readonly selectedFields: ReadonlySet<string>;
  readonly refreshOptionSnapshot?: boolean;
}): DraftRepinInput {
  const updatedInstances = new Set(input.updates.map((update) => update.instance));
  const eligibleCandidates = input.candidates.filter(
    (candidate) => candidate.instance === undefined || updatedInstances.has(candidate.instance),
  );
  const { refillFields, refillValues } = selectRefillEntries(
    eligibleCandidates,
    input.selectedFields,
  );
  const hasRefillValues = Object.keys(refillValues).length > 0;
  return {
    key: input.key,
    definitionVersion: input.definitionVersion,
    expectedRevision: input.expectedRevision,
    instances: input.updates.map((update) => ({
      instance: update.instance,
      priorValueDigest: update.priorPin.valueDigest,
      priorRecords: update.priorPin.records.map((rec) => ({ ...rec })),
    })),
    ...(refillFields.length > 0
      ? {
          refillFields,
          ...(hasRefillValues ? { refillValues } : {}),
        }
      : {}),
    ...(input.refreshOptionSnapshot !== undefined
      ? { refreshOptionSnapshot: input.refreshOptionSnapshot }
      : {}),
  };
}

/**
 * Extracts strictly the preparer-selected refill field paths and values.
 * Fields whose `proposedValue` is `undefined` are omitted from `refillValues`
 * so server-side re-pin logic can derive values without overwriting answers with `undefined`.
 */
export function selectRefillEntries(
  candidates: readonly RefillFieldCandidate[],
  selectedFields: ReadonlySet<string>,
): {
  readonly refillFields: string[];
  readonly refillValues: Record<string, unknown>;
} {
  const refillFields: string[] = [];
  const refillValues: Record<string, unknown> = {};
  const seen = new Set<string>();
  for (const candidate of candidates) {
    if (!selectedFields.has(candidate.fieldPath) || seen.has(candidate.fieldPath)) continue;
    seen.add(candidate.fieldPath);
    refillFields.push(candidate.fieldPath);
    if (candidate.proposedValue !== undefined) {
      refillValues[candidate.fieldPath] = candidate.proposedValue;
    }
  }
  return { refillFields, refillValues };
}

/**
 * Pure projection helper showing how a selected subset of refill fields updates answer data
 * across flat or nested `FieldRef` paths without touching unselected answers.
 */
export function applySelectedRefillToData(
  currentData: Readonly<Record<string, unknown>>,
  candidates: readonly RefillFieldCandidate[],
  selectedFields: ReadonlySet<string>,
): Record<string, unknown> {
  let next = cloneJsonValue(currentData);
  const { refillFields, refillValues } = selectRefillEntries(candidates, selectedFields);
  for (const fieldPath of refillFields) {
    if (Object.hasOwn(refillValues, fieldPath)) {
      next = setFieldRefValue(next, fieldPath, refillValues[fieldPath]);
    }
  }
  return next;
}

export function formatFieldPreviewValue(value: unknown): string {
  if (value === undefined || value === null || value === '') return 'Empty';
  if (isRawJsonLeaf(value)) {
    return (value as { rawJSON: string }).rawJSON;
  }
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  try {
    return JSON.stringify(value);
  } catch {
    return 'Structured value';
  }
}

export function repinResultErrorMessage(
  status: Exclude<DraftRepinResult['status'], 'repinned'> | 'error',
): string {
  switch (status) {
    case 'conflict':
      return 'This draft was updated elsewhere or has already been signed. Your current answers were not changed. Reload the draft and try again.';
    case 'pin-unavailable':
      return 'The newer referenced filing is currently unavailable. Your current draft and answers were not changed.';
    case 'denied':
      return 'You do not have permission to update this draft. Your current answers were not changed.';
    case 'unavailable':
    case 'error':
      return 'The update could not be completed right now. Your current draft and answers were not changed.';
  }
}
