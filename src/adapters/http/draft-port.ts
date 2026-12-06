/**
 * @filedesc Live HTTP implementations of `@formspec-org/surface` `DraftPort` and
 * `@formspec-org/types` `ResponseSelector` backed directly by `formspec-server` endpoints.
 */
import { parseJsonExact } from '@formspec-org/integrity-canonical';
import { deepEqual } from '@formspec-org/engine/render';
import type { SurfaceDraftFence } from '@formspec-org/surface-react';
import type {
  DraftKey,
  DraftLoadResult,
  DraftPort,
  DraftRecord,
  DraftRepinInput,
  DraftRepinResult,
  DraftSaveInput,
  DraftSaveResult,
  DraftStartInput,
  DraftStartResult,
  FormStatusDraftObservation,
  FilingLoadResult,
  StatusReader,
  FormStatusQuery,
  FormSubjectMatch,
  FilingObservation,
  FormStatusObservation,
  MatchedFilingObservation,
} from '@formspec-org/surface';
import { canonicalDraftProgress } from '@formspec-org/surface';
import type {
  Author,
  Explanation,
  FormResponse,
  GroupedAcknowledgement,
  InstanceExplanation,
  ResolvedInstanceRecord,
  ResponseSelectionDelivery,
  ResponseSelectionOutcome,
  ResponseSelectionRequest,
  ResponseSelector,
  Sha256Digest,
} from '@formspec-org/types';
import type { components } from '../../api/generated/source-public.js';
import { IDEMPOTENCY_KEY_HEADER } from '../../shared/idempotency-key.ts';
import { generateIdempotencyKey } from '../../shared/idempotency-key.ts';
import { isRecord } from '../../shared/is-record.ts';
import { isProblemJson, type ProblemJson } from '../../shared/problem-json.ts';
import { parseScopeKey, scopeKeyHeaders, type ScopeKey } from '../../shared/scope-key.ts';
import { assertSynchronousGuard } from '../../shared/synchronous-guard.ts';
import { defaultFetch, HttpAdapterError, type AccessTokenProvider, type FetchLike } from './http-client.ts';

export interface ResolvedFormTarget {
  readonly formId: string;
  readonly formVersionId: string;
}

export type FormTargetResolver = (
  scope: string,
  definitionUrl: string,
  definitionVersion?: string,
) => Promise<ResolvedFormTarget> | ResolvedFormTarget;

export interface HttpDraftPortConfig {
  readonly baseUrl: string;
  /** Optional mapping from Surface scope label to 64-hex `x-stack-scope-key`. */
  readonly scopeKeys?: Readonly<Record<string, ScopeKey>>;
  /** Optional fallback 64-hex scope key when a scope label is not in `scopeKeys`. */
  readonly defaultScopeKey?: ScopeKey;
  /** Optional default Surface scope label when `readSummaries` receives no `previewScope`. */
  readonly defaultScope?: string;
  /** When set, refuses any operation whose target scope differs from `pinnedScope`. */
  readonly pinnedScope?: string;
  /** Resolves `(scope, definitionUrl, definitionVersion?)` to server `(formId, formVersionId)`. */
  readonly resolveForm: FormTargetResolver;
  /** Bearer credential provider; may inspect the target Surface scope label. */
  readonly accessToken?:
    | string
    | ((scope: string) => Promise<string | undefined> | string | undefined);
  readonly fetchImpl?: FetchLike;
  /** Whether `readSummaries` requests live filing/WOS disposition joins (default `true`). */
  readonly includeFilings?: boolean;
  /** Optional enriched status reader used to find the exact filed record. */
  readonly statusReader?: StatusReader;
}

/** Explicit ADR 0175 authorized Definition version-mismatch re-pin request. */
export interface DraftVersionRepinInput {
  readonly key: DraftKey;
  /** Stored Definition version observed from the `version-mismatch` load result. */
  readonly storedVersion: string;
  /** Target Definition version to re-pin the draft onto. */
  readonly targetDefinitionVersion: string;
  /** Compare-and-save fence — stale revisions are refused with `conflict`. */
  readonly expectedRevision: string;
  /** Optional `at-open` response instances to re-pin alongside the Definition version update. */
  readonly instances?: readonly DraftRepinInput['instances'][number][];
  /** Optional preparer-selected field paths to refill; unselected answers stay untouched. */
  readonly refillFields?: readonly string[];
  /** Optional explicit refill values for `refillFields`. */
  readonly refillValues?: Readonly<Record<string, unknown>>;
  /** Whether to refresh remote option snapshots alongside the version re-pin (default `true`). */
  readonly refreshOptionSnapshot?: boolean;
}

export interface RawHttpResult {
  readonly status: number;
  readonly rawText: string;
  readonly parsed: unknown;
  readonly problem?: ProblemJson;
}

export interface DraftRevisionPatchInput {
  readonly scope?: string;
  readonly draftId: string;
  /** Pre-serialized exact canonical Response JSON (preserves exact numeric literals). */
  readonly responseJson: string;
  /** Pre-serialized exact `draft_state` JSON; derived from `responseJson.data` when omitted. */
  readonly draftStateJson?: string;
  /** Optional pre-serialized editable engine snapshot JSON. */
  readonly snapshotJson?: string;
  readonly expectedDraftVersion?: number;
  readonly progressSummary?: {
    readonly sections: readonly { readonly id?: string; readonly fields: readonly string[] }[];
    readonly progress: Record<string, unknown>;
  } | null;
  readonly draftFence?: { readonly revision: number | string };
  readonly tokenOverride?: string;
  readonly assertCurrent?: () => void;
  readonly assertBeforeDispatch?: () => void;
  readonly signal?: AbortSignal;
}

export interface DraftRevisionRepinInput {
  readonly scope?: string;
  readonly draftId: string;
  readonly expectedDraftVersion: number;
  readonly draftFence?: { readonly revision: number | string };
  readonly instances: readonly {
    readonly instance: string;
    readonly priorValueDigest: string;
    readonly priorRecords?: readonly {
      readonly responseId: string;
      readonly definitionVersion?: string;
      readonly responseHash?: string;
    }[];
  }[];
  readonly refillFields?: readonly string[];
  readonly refillValues?: Readonly<Record<string, unknown>>;
  readonly refreshOptionSnapshot?: boolean;
  readonly targetFormVersionId?: string;
  readonly targetDefinitionVersion?: string;
  readonly storedDefinitionVersion?: string;
  readonly tokenOverride?: string;
  readonly assertCurrent?: () => void;
  readonly assertBeforeDispatch?: () => void;
  readonly signal?: AbortSignal;
}

export interface DraftProgressBatchRawInput {
  readonly scope?: string;
  readonly includeFilings?: boolean;
  readonly queries: readonly {
    readonly key: string;
    readonly definitionUrl: string;
    readonly definitionVersion: string;
    readonly subject?: {
      readonly type: string;
      readonly keys: Readonly<Record<string, string | number>>;
    };
    readonly subjectMatch?: FormSubjectMatch;
    readonly draftId?: string;
    readonly sections: readonly { readonly id?: string; readonly fields: readonly string[] }[];
  }[];
  readonly tokenOverride?: string;
  readonly signal?: AbortSignal;
}

interface ParsedDraftView {
  readonly draftId: string;
  readonly draftVersion: number;
  readonly definitionVersion?: string;
  readonly isInitializationOnly: boolean;
  readonly subject?: NonNullable<DraftKey['subject']>;
  readonly selectionPins: Record<string, ResponseSelectionDelivery>;
  readonly canonicalResponse?: Record<string, unknown> | null;
}

const PIN_UNAVAILABLE_PREFIX = 'PIN_UNAVAILABLE:';

function wireProgressSections(
  sections: readonly { readonly id?: string; readonly fields: readonly string[] }[],
): { id: string; fields: string[] }[] {
  return sections.flatMap((section) =>
    section.id !== undefined && section.id.trim().length > 0
      ? [{ id: section.id, fields: [...section.fields] }]
      : [],
  );
}

function extractPinUnavailableInstance(problem?: ProblemJson): string | undefined {
  const detail = problem?.detail ?? problem?.title;
  if (typeof detail !== 'string') return undefined;
  const idx = detail.indexOf(PIN_UNAVAILABLE_PREFIX);
  if (idx < 0) return undefined;
  const rest = detail.slice(idx + PIN_UNAVAILABLE_PREFIX.length);
  const colon = rest.indexOf(':');
  const instance = (colon >= 0 ? rest.slice(0, colon) : rest).trim();
  return instance.length > 0 ? instance : undefined;
}

function formatRevision(draftId: string, draftVersion: number): string {
  return `${draftId}:${draftVersion}`;
}

function parseRevision(revision: string): { draftId: string; draftVersion: number } | undefined {
  const separator = revision.lastIndexOf(':');
  if (separator <= 0 || separator >= revision.length - 1) return undefined;
  const draftId = revision.slice(0, separator);
  const versionText = revision.slice(separator + 1);
  if (!/^[1-9][0-9]*$/.test(versionText)) return undefined;
  const draftVersion = Number(versionText);
  if (!Number.isSafeInteger(draftVersion) || draftVersion < 1) return undefined;
  return { draftId, draftVersion };
}

/** Submit can omit hidden fields. Every answer it retains must match the saved draft. */
function matchesSavedAnswers(candidate: unknown, saved: unknown): boolean {
  const isRawJson = 'isRawJSON' in JSON && typeof JSON.isRawJSON === 'function' ? JSON.isRawJSON : undefined;
  if (Array.isArray(candidate)) {
    return Array.isArray(saved) && candidate.length === saved.length
      && candidate.every((answer, index) => matchesSavedAnswers(answer, saved[index]));
  }
  if (isRecord(candidate) && isRecord(saved) && !isRawJson?.(candidate) && !isRawJson?.(saved)) {
    return Object.entries(candidate).every(([key, answer]) =>
      Object.hasOwn(saved, key) && matchesSavedAnswers(answer, saved[key]));
  }
  return deepEqual(candidate, saved);
}

function newIdempotencyKey(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function isSha256Digest(value: unknown): value is Sha256Digest {
  return typeof value === 'string' && /^sha256:[0-9a-f]{64}$/.test(value);
}

function parseSavedAuthor(value: unknown): Author | undefined {
  if (!isRecord(value) || typeof value.id !== 'string' || value.id.length === 0) return undefined;
  return typeof value.name === 'string'
    ? { id: value.id, name: value.name }
    : { id: value.id };
}

function parseSavedExplanations(raw: unknown): readonly Explanation[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: Explanation[] = [];
  for (const item of raw) {
    if (
      !isRecord(item) ||
      !isSha256Digest(item.basis) ||
      typeof item.recorded !== 'string' ||
      item.recorded.length === 0
    ) {
      return undefined;
    }
    const author = parseSavedAuthor(item.author);
    if (!author) return undefined;
    if (item.group === true) {
      if (typeof item.code !== 'string' || !Array.isArray(item.paths) || item.paths.length === 0) {
        return undefined;
      }
      const paths: string[] = [];
      for (const p of item.paths) {
        if (typeof p !== 'string') return undefined;
        paths.push(p);
      }
      const [firstPath, ...restPaths] = paths;
      if (firstPath === undefined) return undefined;
      const ack: GroupedAcknowledgement = {
        code: item.code,
        group: true,
        paths: [firstPath, ...restPaths],
        basis: item.basis,
        author,
        recorded: item.recorded,
        ...(typeof item.partyRef === 'string' ? { partyRef: item.partyRef } : {}),
      };
      out.push(ack);
    } else {
      if (typeof item.shapeId !== 'string' || typeof item.path !== 'string') {
        return undefined;
      }
      const inst: InstanceExplanation = {
        shapeId: item.shapeId,
        path: item.path,
        basis: item.basis,
        author,
        recorded: item.recorded,
        ...(typeof item.text === 'string' ? { text: item.text } : {}),
      };
      out.push(inst);
    }
  }
  return out;
}

function parseSubject(value: unknown): NonNullable<DraftKey['subject']> | undefined {
  if (!isRecord(value)) return undefined;
  const { id, type, keys } = value;
  if (!isNonEmptyString(id) || !isNonEmptyString(type) || !isRecord(keys)) {
    return undefined;
  }
  // Exact JSON parsing can represent a numeric literal as a raw JSON object.
  if ('isRawJSON' in JSON && typeof JSON.isRawJSON === 'function' && JSON.isRawJSON(keys)) {
    return undefined;
  }
  const entries: [string, string | number][] = [];
  for (const [key, entry] of Object.entries(keys)) {
    if (typeof entry !== 'string' && !(typeof entry === 'number' && Number.isFinite(entry))) {
      return undefined;
    }
    entries.push([key, entry]);
  }
  return { id, type, keys: Object.fromEntries(entries) };
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function parseInstanceRecord(
  item: Record<string, unknown>,
  allowNullHash = false,
): ResolvedInstanceRecord | undefined {
  const { responseId, definitionVersion, responseHash } = item;
  if (!isNonEmptyString(responseId) || !isNonEmptyString(definitionVersion)) return undefined;
  if (responseHash === undefined || (allowNullHash && responseHash === null)) {
    return { responseId, definitionVersion };
  }
  if (!isSha256Digest(responseHash)) return undefined;
  return { responseId, definitionVersion, responseHash };
}

function parseSelectionFields<RecordType extends ResolvedInstanceRecord>(
  value: Record<string, unknown>,
  parseRecord: (item: unknown) => RecordType | undefined,
): (Omit<ResponseSelectionDelivery, 'records'> & { records: RecordType[] }) | undefined {
  if (
    !Array.isArray(value.records) ||
    !isSha256Digest(value.valueDigest) ||
    typeof value.none !== 'boolean' ||
    typeof value.pinned !== 'boolean' ||
    !Object.hasOwn(value, 'value')
  ) {
    return undefined;
  }
  const records: RecordType[] = [];
  for (const item of value.records) {
    const record = parseRecord(item);
    if (!record) return undefined;
    records.push(record);
  }
  let mapping: ResponseSelectionDelivery['mapping'] | undefined;
  if (value.mapping !== undefined) {
    if (!isRecord(value.mapping) || typeof value.mapping.url !== 'string' || !isSha256Digest(value.mapping.digest)) {
      return undefined;
    }
    mapping = { url: value.mapping.url, digest: value.mapping.digest };
  }
  return {
    value: value.value,
    records,
    valueDigest: value.valueDigest,
    none: value.none,
    pinned: value.pinned,
    ...(mapping !== undefined ? { mapping } : {}),
  };
}

function parseSelectionDelivery(value: unknown): ResponseSelectionDelivery | undefined {
  if (!isRecord(value)) return undefined;
  return parseSelectionFields(value, (item) => {
    if (!isRecord(item) || Object.keys(item).some(
      (key) => key !== 'responseId' && key !== 'definitionVersion' && key !== 'responseHash',
    )) return undefined;
    return parseInstanceRecord(item);
  });
}

/** Keep only the fields admitted by the persisted response selection schema. */
export function canonicalPinDelivery(delivery: ResponseSelectionDelivery): ResponseSelectionDelivery {
  const { value, valueDigest, none, pinned, mapping } = delivery;
  return {
    value,
    valueDigest,
    none,
    pinned,
    ...(mapping !== undefined ? { mapping } : {}),
    records: delivery.records.map(({ responseId, definitionVersion, responseHash }) => ({
      responseId,
      definitionVersion,
      ...(responseHash !== undefined ? { responseHash } : {}),
    })),
  };
}

function parseSelectedRecord(item: unknown): SelectedInstanceRecordWithSubject | undefined {
  if (!isRecord(item)) return undefined;
  const record = parseInstanceRecord(item);
  if (!record || item.subject === undefined) return record;
  const subject = parseSubject(item.subject);
  return subject ? { ...record, subject } : undefined;
}

function parseSelectionOutcome(value: unknown): HttpResponseSelectionOutcome {
  if (!isRecord(value) || value.status !== 'available') {
    return { status: 'unavailable' };
  }
  const delivery = parseSelectionFields(value, parseSelectedRecord);
  if (!delivery) return { status: 'unavailable' };
  let newer: HttpAvailableResponseSelection['newer'];
  if (value.newer !== undefined) {
    if (
      !isRecord(value.newer) ||
      !isNonEmptyString(value.newer.responseId) ||
      !isSha256Digest(value.newer.responseHash)
    ) {
      return { status: 'unavailable' };
    }
    newer = {
      responseId: value.newer.responseId,
      responseHash: value.newer.responseHash,
    };
  }
  return {
    status: 'available',
    ...delivery,
    ...(newer !== undefined ? { newer } : {}),
  };
}

function parseSelectionListPage(value: unknown): SealedSelectionListOutcome {
  if (!isRecord(value) || !Array.isArray(value.items) || typeof value.searchIncomplete !== 'boolean') {
    return { status: 'unavailable' };
  }
  const nextCursor = value.nextCursor ?? undefined;
  if (nextCursor !== undefined && !isNonEmptyString(nextCursor)) return { status: 'unavailable' };

  const items: SealedSelectionListItem[] = [];
  for (const item of value.items) {
    if (!isRecord(item)) return { status: 'unavailable' };
    const record = parseInstanceRecord(item, true);
    const { authored, kind, data } = item;
    const subject = parseSubject(item.subject);
    if (
      !record || !isNonEmptyString(authored) || (kind !== 'filing' && kind !== 'open-draft') ||
      !subject || !Object.hasOwn(item, 'data')
    ) {
      return { status: 'unavailable' };
    }
    items.push({ ...record, authored, kind, subject, data });
  }
  return {
    status: 'available',
    items,
    ...(nextCursor !== undefined ? { nextCursor } : {}),
    searchIncomplete: value.searchIncomplete,
  };
}

function parseDraftView(value: unknown): ParsedDraftView | undefined {
  if (!isRecord(value)) return undefined;
  if (
    typeof value.draft_id !== 'string' ||
    typeof value.draft_version !== 'number' ||
    !Number.isSafeInteger(value.draft_version) ||
    value.draft_version < 1
  ) {
    return undefined;
  }
  const selectionPins: Record<string, ResponseSelectionDelivery> = {};
  if (value.selection_pins !== undefined && value.selection_pins !== null) {
    if (!isRecord(value.selection_pins)) return undefined;
    for (const [name, rawPin] of Object.entries(value.selection_pins)) {
      const parsed = parseSelectionDelivery(rawPin);
      if (!parsed) return undefined;
      selectionPins[name] = parsed;
    }
  }
  let subject: NonNullable<DraftKey['subject']> | undefined;
  if (value.subject !== undefined && value.subject !== null) {
    subject = parseSubject(value.subject);
    if (!subject) return undefined;
  }
  const canonicalResponse =
    value.canonical_response === null
      ? null
      : isRecord(value.canonical_response)
        ? value.canonical_response
        : undefined;
  return {
    draftId: value.draft_id,
    draftVersion: value.draft_version,
    ...(typeof value.definition_version === 'string'
      ? { definitionVersion: value.definition_version }
      : {}),
    isInitializationOnly: value.is_initialization_only === true,
    ...(subject ? { subject } : {}),
    selectionPins,
    ...(canonicalResponse !== undefined ? { canonicalResponse } : {}),
  };
}

function parseSubjectMatchStatus(value: unknown): 'matched' | 'none' | 'ambiguous' | undefined {
  return value === 'matched' || value === 'none' || value === 'ambiguous' ? value : undefined;
}

function matchesRequestedPin(
  requested: ResponseSelectionDelivery,
  actual: ResponseSelectionDelivery,
): boolean {
  if (!actual.pinned) return false;
  if (actual.valueDigest !== requested.valueDigest || actual.none !== requested.none) {
    return false;
  }
  if (actual.records.length !== requested.records.length) {
    return false;
  }
  for (let i = 0; i < requested.records.length; i += 1) {
    const reqRec = requested.records[i];
    const actRec = actual.records[i];
    if (
      !reqRec ||
      !actRec ||
      actRec.responseId !== reqRec.responseId ||
      actRec.definitionVersion !== reqRec.definitionVersion ||
      actRec.responseHash !== reqRec.responseHash
    ) {
      return false;
    }
  }
  return true;
}

function subjectMatchesInput(
  returned: NonNullable<DraftKey['subject']>,
  expected: { readonly type: string; readonly keys: Readonly<Record<string, string | number>> },
): boolean {
  if (returned.type !== expected.type) return false;
  for (const [k, v] of Object.entries(expected.keys)) {
    if (returned.keys[k] !== v) return false;
  }
  return true;
}

function parseDraftObservation(value: unknown): FormStatusDraftObservation {
  if (!isRecord(value)) return { status: 'unavailable' };
  if (
    value.status === 'absent' ||
    value.status === 'stale' ||
    value.status === 'unavailable' ||
    value.status === 'denied'
  ) {
    return { status: value.status };
  }
  const current = canonicalDraftProgress(value);
  return current ?? { status: 'unavailable' };
}

function parseFilingObservation(value: unknown): FilingObservation {
  if (!isRecord(value)) return { status: 'unavailable' };
  if (value.status === 'none' || value.status === 'unavailable' || value.status === 'denied') {
    return { status: value.status };
  }
  if (
    (value.status === 'filed' ||
      value.status === 'returned' ||
      value.status === 'accepted' ||
      value.status === 'accepted-with-comments' ||
      value.status === 'best-and-final' ||
      value.status === 'closed-without-acceptance' ||
      value.status === 'reopened') &&
    typeof value.receiptRef === 'string' &&
    isSha256Digest(value.responseHash) &&
    (value.review === 'available' || value.review === 'unavailable') &&
    (value.comments === undefined ||
      (Array.isArray(value.comments) &&
        value.comments.every((c): c is string => typeof c === 'string')))
  ) {
    const out: MatchedFilingObservation = {
      status: value.status,
      receiptRef: value.receiptRef,
      responseHash: value.responseHash,
      review: value.review,
      comments: value.comments === undefined ? [] : [...value.comments],
    };
    return out;
  }
  return { status: 'unavailable' };
}

/**
 * Extracts the exact verbatim JSON substring for one top-level property of a JSON object
 * without parsing numbers through IEEE-754 `Number` (preserving 18-digit exact decimals).
 */
export function extractJsonObjectMember(jsonText: string, memberName: string): string | undefined {
  const len = jsonText.length;
  let pos = skipWhitespace(jsonText, 0);
  if (pos >= len || jsonText[pos] !== '{') return undefined;
  pos = skipWhitespace(jsonText, pos + 1);
  if (pos < len && jsonText[pos] === '}') return undefined;

  while (pos < len) {
    if (jsonText[pos] !== '"') return undefined;
    const keyEnd = scanJsonString(jsonText, pos);
    if (keyEnd < 0) return undefined;
    const parsedKey: unknown = JSON.parse(jsonText.slice(pos, keyEnd));
    if (typeof parsedKey !== 'string') return undefined;
    pos = skipWhitespace(jsonText, keyEnd);
    if (pos >= len || jsonText[pos] !== ':') return undefined;
    const valStart = skipWhitespace(jsonText, pos + 1);
    const valEnd = scanJsonValue(jsonText, valStart);
    if (valEnd < 0) return undefined;
    if (parsedKey === memberName) {
      return jsonText.slice(valStart, valEnd);
    }
    pos = skipWhitespace(jsonText, valEnd);
    if (pos >= len) return undefined;
    if (jsonText[pos] === '}') return undefined;
    if (jsonText[pos] !== ',') return undefined;
    pos = skipWhitespace(jsonText, pos + 1);
  }
  return undefined;
}

function assertJsonObjectText(jsonText: string): void {
  let parsedRoot: unknown;
  try {
    parsedRoot = JSON.parse(jsonText);
  } catch {
    throw new HttpAdapterError('Draft response JSON must be valid JSON', 400);
  }
  if (!isRecord(parsedRoot)) {
    throw new HttpAdapterError('Draft response JSON must be a JSON object', 400);
  }
  if (!isRecord(parsedRoot.data)) {
    throw new HttpAdapterError('Draft response JSON is missing data object', 400);
  }
}

function replaceJsonObjectMember(
  jsonText: string,
  memberName: string,
  valueJson: string | undefined,
): string {
  assertJsonObjectText(jsonText);
  const len = jsonText.length;
  let pos = skipWhitespace(jsonText, 0);
  if (pos >= len || jsonText[pos] !== '{') {
    throw new HttpAdapterError('Malformed draft response JSON object', 400);
  }
  pos = skipWhitespace(jsonText, pos + 1);
  const parts: string[] = [];
  if (pos < len && jsonText[pos] !== '}') {
    while (pos < len) {
      if (jsonText[pos] !== '"') {
        throw new HttpAdapterError('Malformed draft response JSON object', 400);
      }
      const keyEnd = scanJsonString(jsonText, pos);
      if (keyEnd < 0) {
        throw new HttpAdapterError('Malformed draft response JSON object', 400);
      }
      const keyRaw = jsonText.slice(pos, keyEnd);
      const parsedKey: unknown = JSON.parse(keyRaw);
      if (typeof parsedKey !== 'string') {
        throw new HttpAdapterError('Malformed draft response JSON object', 400);
      }
      pos = skipWhitespace(jsonText, keyEnd);
      if (pos >= len || jsonText[pos] !== ':') {
        throw new HttpAdapterError('Malformed draft response JSON object', 400);
      }
      const valStart = skipWhitespace(jsonText, pos + 1);
      const valEnd = scanJsonValue(jsonText, valStart);
      if (valEnd < 0) {
        throw new HttpAdapterError('Malformed draft response JSON object', 400);
      }
      if (parsedKey !== memberName) {
        parts.push(`${keyRaw}:${jsonText.slice(valStart, valEnd)}`);
      }
      pos = skipWhitespace(jsonText, valEnd);
      if (pos >= len) {
        throw new HttpAdapterError('Malformed draft response JSON object', 400);
      }
      if (jsonText[pos] === '}') break;
      if (jsonText[pos] !== ',') {
        throw new HttpAdapterError('Malformed draft response JSON object', 400);
      }
      pos = skipWhitespace(jsonText, pos + 1);
    }
  }
  if (pos >= len || jsonText[pos] !== '}' || skipWhitespace(jsonText, pos + 1) !== len) {
    throw new HttpAdapterError('Malformed draft response JSON object', 400);
  }
  if (valueJson !== undefined) {
    parts.push(`${JSON.stringify(memberName)}:${valueJson}`);
  }
  return `{${parts.join(',')}}`;
}

function skipWhitespace(text: string, pos: number): number {
  let i = pos;
  while (i < text.length) {
    const code = text.charCodeAt(i);
    if (code === 0x20 || code === 0x09 || code === 0x0a || code === 0x0d) {
      i += 1;
    } else {
      break;
    }
  }
  return i;
}

function scanJsonString(text: string, start: number): number {
  let i = start + 1;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '\\') {
      i += 2;
      continue;
    }
    if (ch === '"') return i + 1;
    i += 1;
  }
  return -1;
}

function scanJsonValue(text: string, start: number): number {
  if (start >= text.length) return -1;
  const ch = text[start];
  if (ch === '"') return scanJsonString(text, start);
  if (ch === '{' || ch === '[') {
    const open = ch;
    const close = ch === '{' ? '}' : ']';
    let depth = 0;
    let i = start;
    while (i < text.length) {
      const c = text[i];
      if (c === '"') {
        i = scanJsonString(text, i);
        if (i < 0) return -1;
        continue;
      }
      if (c === open) depth += 1;
      else if (c === close) {
        depth -= 1;
        if (depth === 0) return i + 1;
      }
      i += 1;
    }
    return -1;
  }
  let i = start;
  while (i < text.length) {
    const c = text[i];
    if (c === ',' || c === '}' || c === ']' || c === ' ' || c === '\t' || c === '\n' || c === '\r') {
      break;
    }
    i += 1;
  }
  return i > start ? i : -1;
}

function subjectInputWire(
  subject: DraftKey['subject'],
): { type: string; keys: Record<string, string | number> } | undefined {
  if (!subject) return undefined;
  return {
    type: subject.type,
    keys: { ...subject.keys },
  };
}

function extractDraftRecord(view: ParsedDraftView, rawText: string): DraftRecord | undefined {
  const responseSlice = extractJsonObjectMember(rawText, 'canonical_response');
  if (!responseSlice || responseSlice === 'null') return undefined;
  const snapshotSlice = extractJsonObjectMember(rawText, 'draft_snapshot');
  let snapshotJson: string;
  if (snapshotSlice && snapshotSlice !== 'null') {
    snapshotJson = snapshotSlice;
  } else {
    const defUrl =
      typeof view.canonicalResponse?.definitionUrl === 'string'
        ? view.canonicalResponse.definitionUrl
        : '';
    const defVer =
      view.definitionVersion ??
      (typeof view.canonicalResponse?.definitionVersion === 'string'
        ? view.canonicalResponse.definitionVersion
        : '');
    const dataSlice = extractJsonObjectMember(responseSlice, 'data') ?? '{}';
    snapshotJson = `{"definitionUrl":${JSON.stringify(defUrl)},"definitionVersion":${JSON.stringify(defVer)},"data":${dataSlice}}`;
  }
  return {
    revision: formatRevision(view.draftId, view.draftVersion),
    snapshotJson,
    responseJson: responseSlice,
    pins: { ...view.selectionPins },
  };
}

/**
 * Live `DraftPort` adapter speaking directly to `formspec-server` HTTP routes without mocks.
 */
export class HttpDraftPort implements DraftPort {
  private readonly baseUrl: string;
  private readonly scopeKeys: Readonly<Record<string, ScopeKey>>;
  private readonly defaultScopeKey?: ScopeKey;
  private readonly defaultScope?: string;
  private readonly pinnedScope?: string;
  private readonly resolveForm: FormTargetResolver;
  private readonly accessToken?: HttpDraftPortConfig['accessToken'];
  private readonly fetchImpl: FetchLike;
  private readonly includeFilings: boolean;
  private readonly statusReader?: StatusReader;

  constructor(config: HttpDraftPortConfig) {
    if (!config.baseUrl.trim()) {
      throw new Error('HttpDraftPort baseUrl is required');
    }
    this.baseUrl = config.baseUrl.replace(/\/+$/, '');
    this.scopeKeys = config.scopeKeys ?? {};
    this.defaultScopeKey = config.defaultScopeKey;
    this.defaultScope = config.defaultScope;
    this.pinnedScope = config.pinnedScope;
    this.resolveForm = config.resolveForm;
    this.accessToken = config.accessToken;
    this.fetchImpl = config.fetchImpl ?? defaultFetch();
    this.includeFilings = config.includeFilings ?? true;
    this.statusReader = config.statusReader;
  }

  private isScopePermitted(scope: string): boolean {
    return this.pinnedScope === undefined || scope === this.pinnedScope;
  }

  private resolveExplicitScopeKey(scope: string): ScopeKey | undefined {
    if (Object.hasOwn(this.scopeKeys, scope)) {
      const mapped = this.scopeKeys[scope];
      return mapped === undefined ? undefined : parseScopeKey(mapped);
    }
    if (/^[0-9a-f]{64}$/.test(scope)) {
      return parseScopeKey(scope);
    }
    return undefined;
  }

  private scopeKeyFor(scope: string | undefined): ScopeKey | undefined {
    if (this.pinnedScope !== undefined) {
      if (scope !== undefined && scope.length > 0 && scope !== this.pinnedScope) {
        return undefined;
      }
      const explicit = this.resolveExplicitScopeKey(this.pinnedScope);
      if (explicit !== undefined) return explicit;
      return this.defaultScopeKey === undefined ? undefined : parseScopeKey(this.defaultScopeKey);
    }
    if (scope !== undefined && scope.length > 0) {
      const explicit = this.resolveExplicitScopeKey(scope);
      if (explicit !== undefined) return explicit;
      if (Object.keys(this.scopeKeys).length > 0) {
        return undefined;
      }
      return this.defaultScopeKey === undefined ? undefined : parseScopeKey(this.defaultScopeKey);
    }
    if (this.defaultScope !== undefined && this.defaultScope.length > 0) {
      const fallback = this.resolveExplicitScopeKey(this.defaultScope);
      if (fallback !== undefined) return fallback;
    }
    return this.defaultScopeKey === undefined ? undefined : parseScopeKey(this.defaultScopeKey);
  }

  private effectiveScope(scope: string | undefined): string {
    if (scope !== undefined && scope.length > 0) {
      return scope;
    }
    return this.pinnedScope ?? this.defaultScope ?? '';
  }

  private async tokenFor(scope: string): Promise<string | undefined> {
    if (typeof this.accessToken === 'function') {
      return this.accessToken(scope);
    }
    return this.accessToken;
  }

  private async sendRaw(
    scope: string,
    method: 'GET' | 'POST' | 'PATCH',
    path: string,
    options: {
      rawBody?: string;
      idempotencyKey?: string;
      signal?: AbortSignal;
      tokenOverride?: string;
      assertCurrent?: () => void;
      assertBeforeDispatch?: () => void;
    } = {},
  ): Promise<RawHttpResult> {
    if (this.pinnedScope !== undefined && scope.length > 0 && scope !== this.pinnedScope) {
      throw new HttpAdapterError('Requested scope is outside the pinned runtime boundary', 403);
    }
    options.signal?.throwIfAborted();
    if (options.assertCurrent) assertSynchronousGuard(options.assertCurrent);
    const headers = new Headers();
    headers.set('accept', 'application/json');
    if (options.rawBody !== undefined) {
      headers.set('content-type', 'application/json');
    }
    const resolvedScope = this.effectiveScope(scope);
    const scopeKey = this.scopeKeyFor(resolvedScope);
    if (
      scopeKey === undefined &&
      (this.pinnedScope !== undefined || Object.keys(this.scopeKeys).length > 0)
    ) {
      throw new HttpAdapterError('Requested scope is outside the configured scope boundary', 403);
    }
    for (const [name, value] of Object.entries(scopeKeyHeaders(scopeKey))) {
      headers.set(name, value);
    }
    const token = options.tokenOverride !== undefined
      ? options.tokenOverride
      : await this.tokenFor(resolvedScope);
    options.signal?.throwIfAborted();
    if (options.assertCurrent) assertSynchronousGuard(options.assertCurrent);
    if (token) {
      headers.set('authorization', `Bearer ${token}`);
    }
    if (options.idempotencyKey) {
      headers.set(IDEMPOTENCY_KEY_HEADER, options.idempotencyKey);
    }
    if (options.assertBeforeDispatch) assertSynchronousGuard(options.assertBeforeDispatch);
    const url = `${this.baseUrl}/${path.replace(/^\/+/, '')}`;
    const response = await this.fetchImpl(url, {
      method,
      redirect: 'error',
      headers,
      signal: options.signal,
      body: options.rawBody,
    });
    let rawText = '';
    try {
      options.signal?.throwIfAborted();
      rawText = await response.text();
      options.signal?.throwIfAborted();
    } catch (error) {
      void response.body?.cancel?.().catch(() => {});
      throw error;
    }
    const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
    let parsed: unknown = undefined;
    if (rawText.length > 0 && contentType.includes('json')) {
      try {
        parsed = parseJsonExact(rawText);
      } catch {
        parsed = undefined;
      }
    }
    if (options.assertCurrent) assertSynchronousGuard(options.assertCurrent);
    const problem = !response.ok && isProblemJson(parsed) ? parsed : undefined;
    return { status: response.status, rawText, parsed, problem };
  }

  /** Shared GET `/runtime/forms/{formId}` publication lookup used by converged draft adapters. */
  async resolvePublicationRaw(input: {
    readonly scope?: string;
    readonly formId: string;
    readonly tokenOverride?: string;
    readonly assertCurrent?: () => void;
    readonly signal?: AbortSignal;
  }): Promise<RawHttpResult> {
    return this.sendRaw(
      this.effectiveScope(input.scope),
      'GET',
      `/runtime/forms/${encodeURIComponent(input.formId)}`,
      {
        tokenOverride: input.tokenOverride,
        assertCurrent: input.assertCurrent,
        signal: input.signal,
      },
    );
  }

  /** Shared POST `/runtime/forms/{formId}/drafts` initialization transport. */
  async initializeDraftRaw(input: {
    readonly scope?: string;
    readonly formId: string;
    readonly formVersionId: string;
    readonly resumeExisting?: boolean;
    readonly idempotencyKey: string;
    readonly tokenOverride?: string;
    readonly assertCurrent?: () => void;
    readonly signal?: AbortSignal;
  }): Promise<RawHttpResult> {
    return this.sendRaw(
      this.effectiveScope(input.scope),
      'POST',
      `/runtime/forms/${encodeURIComponent(input.formId)}/drafts`,
      {
        rawBody: JSON.stringify({
          form_version_id: input.formVersionId,
          resume_existing: input.resumeExisting ?? false,
        }),
        idempotencyKey: input.idempotencyKey,
        tokenOverride: input.tokenOverride,
        assertCurrent: input.assertCurrent,
        signal: input.signal,
      },
    );
  }

  /** Shared GET `/drafts/{draftId}` transport used by converged draft adapters. */
  async loadDraftViewById(input: {
    readonly scope?: string;
    readonly draftId: string;
    readonly tokenOverride?: string;
    readonly assertCurrent?: () => void;
    readonly signal?: AbortSignal;
  }): Promise<RawHttpResult> {
    return this.sendRaw(
      this.effectiveScope(input.scope),
      'GET',
      `/drafts/${encodeURIComponent(input.draftId)}`,
      {
        tokenOverride: input.tokenOverride,
        assertCurrent: input.assertCurrent,
        signal: input.signal,
      },
    );
  }

  /** Shared PATCH `/drafts/{draftId}` editable persistence transport. */
  async saveDraftRevisionRaw(input: DraftRevisionPatchInput): Promise<RawHttpResult> {
    if (
      input.expectedDraftVersion !== undefined &&
      (!Number.isSafeInteger(input.expectedDraftVersion) || input.expectedDraftVersion < 1)
    ) {
      throw new HttpAdapterError('Expected draft version must be a positive safe integer', 400);
    }
    assertJsonObjectText(input.responseJson);
    const dataSlice = input.draftStateJson ?? extractJsonObjectMember(input.responseJson, 'data');
    if (!dataSlice || !dataSlice.trimStart().startsWith('{')) {
      throw new HttpAdapterError('Draft response JSON is missing data object', 400);
    }
    const parts: string[] = [
      `"draft_state":${dataSlice}`,
      `"canonical_response":${input.responseJson}`,
    ];
    if (input.snapshotJson !== undefined) {
      parts.push(`"draft_snapshot":${input.snapshotJson}`);
    }
    if (input.expectedDraftVersion !== undefined) {
      parts.push(`"expected_draft_version":${input.expectedDraftVersion}`);
    }
    if (input.progressSummary !== undefined) {
      if (input.progressSummary === null) {
        parts.push('"progress_summary":null');
      } else {
        const summaryWire = {
          sections: wireProgressSections(input.progressSummary.sections),
          progress: input.progressSummary.progress,
        };
        parts.push(`"progress_summary":${JSON.stringify(summaryWire)}`);
      }
    }
    if (input.draftFence !== undefined) {
      parts.push(`"draftFence":${JSON.stringify({ revision: parseDraftFenceRevision(input.draftFence.revision) })}`);
    }
    return this.sendRaw(
      this.effectiveScope(input.scope),
      'PATCH',
      `/drafts/${encodeURIComponent(input.draftId)}`,
      {
        rawBody: `{${parts.join(',')}}`,
        tokenOverride: input.tokenOverride,
        assertCurrent: input.assertCurrent,
        assertBeforeDispatch: input.assertBeforeDispatch,
        signal: input.signal,
      },
    );
  }

  /** Shared POST `/drafts/{draftId}/repin` explicit re-pin transport. */
  async repinDraftRevisionRaw(input: DraftRevisionRepinInput): Promise<RawHttpResult> {
    if (!Number.isSafeInteger(input.expectedDraftVersion) || input.expectedDraftVersion < 1) {
      throw new HttpAdapterError('Expected draft version must be a positive safe integer', 400);
    }
    if (input.refillValues !== undefined) {
      const allowedFields = new Set(input.refillFields ?? []);
      for (const fieldKey of Object.keys(input.refillValues)) {
        if (!allowedFields.has(fieldKey)) {
          throw new HttpAdapterError(
            `refillValues includes unselected field "${fieldKey}"`,
            400,
          );
        }
      }
    }
    const body = JSON.stringify({
      expected_draft_version: input.expectedDraftVersion,
      ...(input.draftFence !== undefined
        ? { draftFence: { revision: parseDraftFenceRevision(input.draftFence.revision) } }
        : {}),
      instances: input.instances.map((entry) => ({
        instance: entry.instance,
        prior_value_digest: entry.priorValueDigest,
        ...(entry.priorRecords !== undefined
          ? {
              prior_records: entry.priorRecords.map((rec) => ({
                response_id: rec.responseId,
                ...(rec.responseHash !== undefined ? { response_hash: rec.responseHash } : {}),
              })),
            }
          : {}),
      })),
      ...(input.refillFields !== undefined ? { refill_fields: [...input.refillFields] } : {}),
      ...(input.refillValues !== undefined ? { refill_values: { ...input.refillValues } } : {}),
      ...(input.refreshOptionSnapshot !== undefined
        ? { refresh_option_snapshot: input.refreshOptionSnapshot }
        : {}),
      ...(input.targetFormVersionId !== undefined
        ? { target_form_version_id: input.targetFormVersionId }
        : {}),
      ...(input.targetDefinitionVersion !== undefined
        ? { target_definition_version: input.targetDefinitionVersion }
        : {}),
      ...(input.storedDefinitionVersion !== undefined
        ? { stored_definition_version: input.storedDefinitionVersion }
        : {}),
    });
    return this.sendRaw(
      this.effectiveScope(input.scope),
      'POST',
      `/drafts/${encodeURIComponent(input.draftId)}/repin`,
      {
        rawBody: body,
        tokenOverride: input.tokenOverride,
        assertCurrent: input.assertCurrent,
        assertBeforeDispatch: input.assertBeforeDispatch,
        signal: input.signal,
      },
    );
  }

  /** Shared POST `/drafts/progress` no-create batch progress read transport. */
  async readProgressBatchRaw(input: DraftProgressBatchRawInput): Promise<RawHttpResult> {
    const payload = JSON.stringify({
      ...(input.includeFilings !== undefined ? { includeFilings: input.includeFilings } : {}),
      queries: input.queries.map((query) => ({
        key: query.key,
        definitionUrl: query.definitionUrl,
        definitionVersion: query.definitionVersion,
        ...(query.subject !== undefined
          ? { subject: { type: query.subject.type, keys: { ...query.subject.keys } } }
          : {}),
        ...(query.subjectMatch !== undefined
          ? {
              subjectMatch: {
                type: query.subjectMatch.type,
                predicates: query.subjectMatch.predicates.map((predicate) => ({
                  key: predicate.key,
                  op: predicate.op,
                  value: predicate.value,
                })),
              },
            }
          : {}),
        ...(query.draftId !== undefined ? { draftId: query.draftId } : {}),
        sections: wireProgressSections(query.sections),
      })),
    });
    return this.sendRaw(this.effectiveScope(input.scope), 'POST', '/drafts/progress', {
      rawBody: payload,
      tokenOverride: input.tokenOverride,
      signal: input.signal,
    });
  }

  /** Start a server-minted unit (alias for `start`, optionally forwarding observed opening pins). */
  async startUnit(
    input: DraftStartInput & { readonly expectedPins?: DraftRecord['pins'] },
  ): Promise<DraftStartResult> {
    return this.start(input);
  }

  async start(
    input: DraftStartInput & { readonly expectedPins?: DraftRecord['pins'] },
  ): Promise<DraftStartResult> {
    if (!this.isScopePermitted(input.scope)) return { status: 'denied' };
    try {
      const target = await this.resolveForm(
        input.scope,
        input.definitionUrl,
        input.definitionVersion,
      );
      let expectedSelectionPins: Record<string, string> | undefined;
      if (input.expectedPins !== undefined) {
        expectedSelectionPins = {};
        for (const [instance, delivery] of Object.entries(input.expectedPins)) {
          expectedSelectionPins[instance] = delivery.valueDigest;
        }
      }
      const body = JSON.stringify({
        form_version_id: target.formVersionId,
        subject: { type: input.subject.type, keys: { ...input.subject.keys } },
        resume_existing: false,
        ...(expectedSelectionPins !== undefined
          ? { expected_selection_pins: expectedSelectionPins }
          : {}),
      });
      const res = await this.sendRaw(
        input.scope,
        'POST',
        `/runtime/forms/${encodeURIComponent(target.formId)}/drafts`,
        { rawBody: body, idempotencyKey: input.attemptId },
      );
      if (res.status === 200) {
        const view = parseDraftView(res.parsed);
        if (!view?.subject || !subjectMatchesInput(view.subject, input.subject)) {
          return { status: 'unavailable' };
        }
        return { status: 'started', subject: view.subject };
      }
      if (res.status === 401 || res.status === 403) return { status: 'denied' };
      if (res.status === 400 || res.status === 422) return { status: 'invalid-subject' };
      if (res.status === 409) {
        const instance = extractPinUnavailableInstance(res.problem);
        if (instance) return { status: 'pin-unavailable', instance };
        return { status: 'conflict' };
      }
      return { status: 'unavailable' };
    } catch {
      return { status: 'unavailable' };
    }
  }

  async submitDraft(
    fence: Readonly<SurfaceDraftFence>,
    candidate: FormResponse,
  ): Promise<{ response: FormResponse; filing: { receiptRef: string; responseHash?: string } } | { failureReason: string }> {
    const revision = parseRevision(fence.revision);
    if (!revision?.draftId.trim()) {
      return { failureReason: 'Hosted submission requires a persisted draft identifier.' };
    }

    try {
      const saved = parseJsonExact(fence.responseJson);
      if (!isRecord(saved) || saved.$formspecResponse !== '1.0' || candidate.$formspecResponse !== '1.0'
        || saved.definitionUrl !== fence.key.definitionUrl || candidate.definitionUrl !== saved.definitionUrl
        || saved.definitionVersion !== fence.definitionVersion || candidate.definitionVersion !== saved.definitionVersion
        || typeof saved.authored !== 'string'
        || (saved.id !== undefined && (typeof saved.id !== 'string' || !saved.id.trim()))
        || (saved.id !== undefined && candidate.id !== undefined && candidate.id !== saved.id)
        || !deepEqual(saved.subject, candidate.subject)
        || !isRecord(saved.data) || !isRecord(candidate.data)
        || !matchesSavedAnswers(candidate.data, saved.data)
        || candidate.status !== 'completed') {
        return { failureReason: 'The submission does not match the saved draft revision.' };
      }

      // The server verifies that omitted answers are hidden and checks the expected revision atomically.
      // For a signed draft, preserve the complete signed Response exactly as the server saved it.
      const signed = Array.isArray(saved.authoredSignatures) && saved.authoredSignatures.length > 0;
      if (signed && (saved.status !== 'completed' || !deepEqual(candidate.data, saved.data))) {
        return { failureReason: 'The submission does not match the signed draft revision.' };
      }
      const response: FormResponse = signed
        ? {
            ...saved, $formspecResponse: '1.0', status: 'completed', data: saved.data, authored: saved.authored,
            definitionUrl: candidate.definitionUrl, definitionVersion: candidate.definitionVersion,
          }
        : { ...candidate, ...(saved.id !== undefined && { id: saved.id }) };
      const responseJson = signed ? fence.responseJson : JSON.stringify(response);
      const dataJson = extractJsonObjectMember(responseJson, 'data');
      if (dataJson === undefined) return { failureReason: 'The submission has no response data.' };
      const res = await this.sendRaw(fence.key.scope, 'POST', `/drafts/${encodeURIComponent(revision.draftId)}/submit`, {
        idempotencyKey: generateIdempotencyKey(),
        rawBody: `{"expected_draft_version":${revision.draftVersion},"response_data":${dataJson},"canonical_response":${responseJson},"signing_requested":${signed}}`,
      });
      if (res.status < 200 || res.status >= 300) {
        return { failureReason: `Hosted submission was refused (HTTP ${res.status}).` };
      }
      if (!isRecord(res.parsed) || res.parsed.status === 'rejected'
        || typeof res.parsed.response_id !== 'string' || !res.parsed.response_id.trim()) {
        return { failureReason: 'Hosted submission did not return a durable response identifier.' };
      }
      const receiptRef = (typeof res.parsed.receipt_id === 'string' && res.parsed.receipt_id.trim())
        || res.parsed.response_id.trim();
      const responseHash = typeof res.parsed.response_hash === 'string' ? res.parsed.response_hash.trim() : '';
      return { response, filing: { receiptRef, ...(responseHash && { responseHash }) } };
    } catch {
      return { failureReason: 'Hosted submission could not be recorded. Please try again.' };
    }
  }

  async loadFiling(key: DraftKey, definitionVersion: string, signal = new AbortController().signal): Promise<FilingLoadResult> {
    signal.throwIfAborted();
    const scope = this.effectiveScope(key.scope);
    if (!this.isScopePermitted(scope)) return { status: 'denied' };
    try {
      const readSummaries = this.statusReader ?? this.readSummaries;
      const summaries = await readSummaries([{
        key: 'filing',
        definitionUrl: key.definitionUrl,
        definitionVersion,
        ...(key.subject && { subject: key.subject }),
        sections: [],
      }], { previewScope: scope, signal });
      signal.throwIfAborted();
      const observation = summaries.get('filing')?.filing;
      if (!observation || observation.status === 'none') return { status: 'absent' };
      if (observation.status === 'denied' || observation.status === 'unavailable') {
        return { status: observation.status };
      }
      if (!('receiptRef' in observation)) return { status: 'unavailable' };
      const { receiptRef, responseHash } = observation;
      if (typeof receiptRef !== 'string' || !receiptRef.trim()
        || typeof responseHash !== 'string' || !responseHash.trim()) return { status: 'unavailable' };

      const res = await this.sendRaw(scope, 'POST', '/responses/exact-read', {
        rawBody: JSON.stringify({
          responseId: receiptRef,
          responseHash,
          expectedDefinitionUrl: key.definitionUrl,
          expectedDefinitionVersion: definitionVersion,
        }),
        signal,
      });
      if (res.status === 401 || res.status === 403) return { status: 'denied' };
      if (res.status !== 200 || !isRecord(res.parsed)) return { status: 'unavailable' };
      const record = res.parsed;
      const response = record.canonicalResponse ?? record.canonical_response;
      if (record.responseId !== receiptRef || record.responseHash !== responseHash
        || record.definitionVersion !== definitionVersion || !isRecord(response)
        || response.$formspecResponse !== '1.0' || response.definitionUrl !== key.definitionUrl
        || response.definitionVersion !== definitionVersion || !isRecord(response.data)) {
        return { status: 'unavailable' };
      }
      return {
        status: 'loaded',
        filing: { responseJson: JSON.stringify(response), definitionVersion, observation },
      };
    } catch (error) {
      signal.throwIfAborted();
      if (error instanceof HttpAdapterError && (error.status === 401 || error.status === 403)) {
        return { status: 'denied' };
      }
      return { status: 'unavailable' };
    }
  }

  async load(
    key: DraftKey,
    definitionVersion: string,
    signal?: AbortSignal,
  ): Promise<DraftLoadResult> {
    if (!this.isScopePermitted(key.scope)) return { status: 'denied' };
    try {
      const target = await this.resolveForm(key.scope, key.definitionUrl, definitionVersion);
      const body = JSON.stringify({
        form_version_id: target.formVersionId,
        ...(key.subject ? { subject: subjectInputWire(key.subject) } : {}),
        resume_existing: true,
      });
      const res = await this.sendRaw(
        key.scope,
        'POST',
        `/runtime/forms/${encodeURIComponent(target.formId)}/drafts`,
        { rawBody: body, idempotencyKey: newIdempotencyKey('load'), signal },
      );
      if (res.status === 401 || res.status === 403) return { status: 'denied' };
      if (res.status === 404) return { status: 'absent' };
      if (res.status !== 200) return { status: 'unavailable' };

      const view = parseDraftView(res.parsed);
      if (!view) return { status: 'unavailable' };
      const revision = formatRevision(view.draftId, view.draftVersion);
      const storedVersion =
        view.definitionVersion ??
        (typeof view.canonicalResponse?.definitionVersion === 'string'
          ? view.canonicalResponse.definitionVersion
          : undefined);
      if (storedVersion !== undefined && storedVersion !== definitionVersion) {
        return { status: 'version-mismatch', storedVersion, revision };
      }
      if (view.isInitializationOnly || view.canonicalResponse == null) {
        return {
          status: 'initialized',
          revision,
          pins: { ...view.selectionPins },
        };
      }
      const draft = extractDraftRecord(view, res.rawText);
      if (!draft) return { status: 'unavailable' };
      return { status: 'loaded', draft };
    } catch {
      return { status: 'unavailable' };
    }
  }

  async save(input: DraftSaveInput): Promise<DraftSaveResult> {
    if (!this.isScopePermitted(input.key.scope)) return { status: 'denied' };
    let responseJson: string;
    if (input.explanations !== undefined) {
      responseJson = replaceJsonObjectMember(
        input.responseJson,
        'explanations',
        input.explanations.length > 0 ? JSON.stringify(input.explanations) : undefined,
      );
    } else {
      assertJsonObjectText(input.responseJson);
      responseJson = input.responseJson;
    }
    const dataSlice = extractJsonObjectMember(responseJson, 'data');
    if (!dataSlice || !dataSlice.trimStart().startsWith('{')) {
      throw new HttpAdapterError('Draft response JSON is missing data object', 400);
    }
    try {
      let draftId: string;
      let expectedDraftVersion: number;

      if (input.expectedRevision === null) {
        const target = await this.resolveForm(
          input.key.scope,
          input.key.definitionUrl,
          input.definitionVersion,
        );
        const expectedPins: Record<string, string> = {};
        if (input.creationPins) {
          for (const [instance, delivery] of Object.entries(input.creationPins)) {
            expectedPins[instance] = delivery.valueDigest;
          }
        }
        const initBody = JSON.stringify({
          form_version_id: target.formVersionId,
          ...(input.key.subject ? { subject: subjectInputWire(input.key.subject) } : {}),
          resume_existing: false,
          expected_selection_pins: expectedPins,
        });
        const initRes = await this.sendRaw(
          input.key.scope,
          'POST',
          `/runtime/forms/${encodeURIComponent(target.formId)}/drafts`,
          { rawBody: initBody, idempotencyKey: newIdempotencyKey('create') },
        );
        if (initRes.status === 401 || initRes.status === 403) return { status: 'denied' };
        if (initRes.status === 409) {
          const instance = extractPinUnavailableInstance(initRes.problem);
          if (instance) return { status: 'pin-unavailable', instance };
          return { status: 'conflict' };
        }
        if (initRes.status !== 200) return { status: 'unavailable' };

        const initView = parseDraftView(initRes.parsed);
        if (!initView) return { status: 'unavailable' };
        // Caller observed absence (`expectedRevision: null`), so an already-saved draft is a conflict.
        if (initView.draftVersion !== 1 || !initView.isInitializationOnly) {
          return { status: 'conflict' };
        }
        draftId = initView.draftId;
        expectedDraftVersion = 1;
      } else {
        const parsed = parseRevision(input.expectedRevision);
        if (!parsed) return { status: 'conflict' };
        draftId = parsed.draftId;
        expectedDraftVersion = parsed.draftVersion;
      }

      const patchRes = await this.saveDraftRevisionRaw({
        scope: input.key.scope,
        draftId,
        responseJson,
        draftStateJson: dataSlice,
        snapshotJson: input.snapshotJson,
        expectedDraftVersion,
        ...(input.summary !== null
          ? {
              progressSummary: {
                sections: input.summary.sections,
                progress: {
                  status: input.summary.progress.status,
                  form: { ...input.summary.progress.form },
                  sections: { ...input.summary.progress.sections },
                },
              },
            }
          : { progressSummary: null }),
      });
      if (patchRes.status === 200) {
        const view = parseDraftView(patchRes.parsed);
        if (!view || view.draftId !== draftId || view.draftVersion <= expectedDraftVersion) {
          return { status: 'unavailable' };
        }
        const rawExplanations = view.canonicalResponse?.explanations;
        let returnedExplanations: readonly Explanation[] | undefined;
        if (rawExplanations !== undefined) {
          returnedExplanations = parseSavedExplanations(rawExplanations);
          if (returnedExplanations === undefined) {
            return { status: 'unavailable' };
          }
        }
        return {
          status: 'saved',
          revision: formatRevision(view.draftId, view.draftVersion),
          ...(returnedExplanations !== undefined
            ? { explanations: returnedExplanations }
            : input.explanations !== undefined && input.explanations.length === 0
              ? { explanations: [] }
              : {}),
        };
      }
      if (patchRes.status === 409) return { status: 'conflict' };
      if (patchRes.status === 401 || patchRes.status === 403 || patchRes.status === 404) {
        return { status: 'denied' };
      }
      return { status: 'unavailable' };
    } catch {
      return { status: 'unavailable' };
    }
  }

  async repinDraft(
    input: DraftRepinInput,
    signal?: AbortSignal,
  ): Promise<DraftRepinResult> {
    if (!this.isScopePermitted(input.key.scope)) return { status: 'denied' };
    const parsedRev = parseRevision(input.expectedRevision);
    if (!parsedRev) return { status: 'conflict' };
    try {
      const res = await this.repinDraftRevisionRaw({
        scope: input.key.scope,
        draftId: parsedRev.draftId,
        expectedDraftVersion: parsedRev.draftVersion,
        instances: input.instances,
        refillFields: input.refillFields,
        refillValues: input.refillValues,
        refreshOptionSnapshot: input.refreshOptionSnapshot,
        signal,
      });
      return this.parseRepinResult(res, {
        draftId: parsedRev.draftId,
        expectedDraftVersion: parsedRev.draftVersion,
      });
    } catch {
      return { status: 'unavailable' };
    }
  }

  /**
   * ADR 0175 explicit authorized Definition version-mismatch re-pin recovery.
   * Preserves compatible answers and only refills preparer-selected fields.
   */
  async repinDefinitionVersion(
    input: DraftVersionRepinInput,
    signal?: AbortSignal,
  ): Promise<DraftRepinResult> {
    if (!this.isScopePermitted(input.key.scope)) return { status: 'denied' };
    const parsedRev = parseRevision(input.expectedRevision);
    if (!parsedRev) return { status: 'conflict' };
    if (!input.storedVersion.trim() || !input.targetDefinitionVersion.trim()) {
      return { status: 'conflict' };
    }
    try {
      const target = await this.resolveForm(
        input.key.scope,
        input.key.definitionUrl,
        input.targetDefinitionVersion,
      );
      const res = await this.repinDraftRevisionRaw({
        scope: input.key.scope,
        draftId: parsedRev.draftId,
        expectedDraftVersion: parsedRev.draftVersion,
        instances: input.instances ?? [],
        refillFields: input.refillFields,
        refillValues: input.refillValues,
        refreshOptionSnapshot: input.refreshOptionSnapshot ?? true,
        targetFormVersionId: target.formVersionId,
        targetDefinitionVersion: input.targetDefinitionVersion,
        storedDefinitionVersion: input.storedVersion,
        signal,
      });
      return this.parseRepinResult(res, {
        draftId: parsedRev.draftId,
        expectedDraftVersion: parsedRev.draftVersion,
        expectedDefinitionVersion: input.targetDefinitionVersion,
        definitionUrl: input.key.definitionUrl,
      });
    } catch {
      return { status: 'unavailable' };
    }
  }

  private parseRepinResult(
    res: RawHttpResult,
    expected: {
      readonly draftId: string;
      readonly expectedDraftVersion: number;
      readonly expectedDefinitionVersion?: string;
      readonly definitionUrl?: string;
    },
  ): DraftRepinResult {
    if (res.status === 200) {
      const view = parseDraftView(res.parsed);
      if (!view) return { status: 'unavailable' };
      if (view.draftId !== expected.draftId || view.draftVersion <= expected.expectedDraftVersion) {
        return { status: 'unavailable' };
      }
      if (expected.expectedDefinitionVersion !== undefined) {
        const canonicalDefVersion =
          view.canonicalResponse && typeof view.canonicalResponse.definitionVersion === 'string'
            ? view.canonicalResponse.definitionVersion
            : undefined;
        const effectiveDefVersion = view.definitionVersion ?? canonicalDefVersion;
        if (effectiveDefVersion !== expected.expectedDefinitionVersion) {
          return { status: 'unavailable' };
        }
        if (canonicalDefVersion !== undefined && canonicalDefVersion !== expected.expectedDefinitionVersion) {
          return { status: 'unavailable' };
        }
      }
      if (
        expected.expectedDefinitionVersion !== undefined &&
        expected.definitionUrl !== undefined &&
        (view.isInitializationOnly || view.canonicalResponse === null)
      ) {
        const snapshotSlice = extractJsonObjectMember(res.rawText, 'draft_snapshot');
        const snapshotJson =
          snapshotSlice && snapshotSlice !== 'null'
            ? snapshotSlice
            : JSON.stringify({
                definitionUrl: expected.definitionUrl,
                definitionVersion: expected.expectedDefinitionVersion,
                data: {},
              });
        const responseJson = JSON.stringify({
          $formspecResponse: '1.0',
          id: view.draftId,
          definitionUrl: expected.definitionUrl,
          definitionVersion: expected.expectedDefinitionVersion,
          status: 'in-progress',
          authored: new Date(0).toISOString(),
          data: {},
        });
        return {
          status: 'repinned',
          draft: {
            revision: formatRevision(view.draftId, view.draftVersion),
            snapshotJson,
            responseJson,
            pins: { ...view.selectionPins },
          },
        };
      }
      const draft = extractDraftRecord(view, res.rawText);
      if (!draft) return { status: 'unavailable' };
      return { status: 'repinned', draft };
    }
    if (res.status === 409) {
      const instance = extractPinUnavailableInstance(res.problem);
      if (instance) return { status: 'pin-unavailable', instance };
      return { status: 'conflict' };
    }
    if (res.status === 401 || res.status === 403 || res.status === 404) {
      return { status: 'denied' };
    }
    return { status: 'unavailable' };
  }

  readSummaries = async (
    queries: readonly FormStatusQuery[],
    input: { previewScope: string | undefined; signal: AbortSignal },
  ): Promise<ReadonlyMap<string, FormStatusObservation>> => {
    const unavailableMap = (
      items: readonly FormStatusQuery[] = queries,
    ): Map<string, FormStatusObservation> =>
      new Map(
        items.map((q) => [
          q.key,
          { draft: { status: 'unavailable' }, filing: { status: 'unavailable' } },
        ]),
      );
    if (queries.length === 0) return new Map();

    if (
      this.pinnedScope !== undefined &&
      input.previewScope !== undefined &&
      input.previewScope !== this.pinnedScope
    ) {
      return unavailableMap();
    }

    const scope = this.effectiveScope(input.previewScope);
    const readBatch = async (
      batch: readonly FormStatusQuery[],
    ): Promise<Map<string, FormStatusObservation>> => {
      if (input.signal.aborted) return unavailableMap(batch);
      try {
        const res = await this.readProgressBatchRaw({
          scope,
          includeFilings: this.includeFilings,
          queries: batch,
          signal: input.signal,
        });
        if (res.status !== 200 || !isRecord(res.parsed) || !isRecord(res.parsed.results)) {
          return unavailableMap(batch);
        }
        const resultsObj = res.parsed.results;
        const filingsObj = isRecord(res.parsed.filings) ? res.parsed.filings : undefined;
        const subjectsObj = isRecord(res.parsed.subjects) ? res.parsed.subjects : undefined;
        const subjectMatchesObj = isRecord(res.parsed.subjectMatches)
          ? res.parsed.subjectMatches
          : undefined;
        const out = new Map<string, FormStatusObservation>();
        for (const query of batch) {
          const rawDraft = resultsObj[query.key];
          const draft = parseDraftObservation(rawDraft);
          const filing = parseFilingObservation(filingsObj?.[query.key]);
          const rawSubjectMatch =
            parseSubjectMatchStatus(subjectMatchesObj?.[query.key]) ??
            (isRecord(rawDraft) ? parseSubjectMatchStatus(rawDraft.subjectMatch) : undefined);
          const resolvedSubject =
            parseSubject(subjectsObj?.[query.key]) ??
            (isRecord(rawDraft) ? parseSubject(rawDraft.subject) : undefined);
          if (rawSubjectMatch === 'none' || rawSubjectMatch === 'ambiguous') {
            out.set(query.key, {
              draft: { status: draft.status === 'absent' ? 'absent' : 'unavailable' },
              filing: { status: filing.status === 'none' ? 'none' : 'unavailable' },
              subjectMatch: rawSubjectMatch,
            });
          } else if (
            rawSubjectMatch === 'matched' &&
            resolvedSubject &&
            draft.status !== 'denied' &&
            filing.status !== 'denied'
          ) {
            out.set(query.key, {
              draft,
              filing,
              subject: resolvedSubject,
              subjectMatch: 'matched',
            });
          } else {
            out.set(query.key, { draft, filing });
          }
        }
        return out;
      } catch {
        return unavailableMap(batch);
      }
    };

    // Source `/drafts/progress` accepts at most 100 queries per request.
    const maxBatchSize = 100;
    if (queries.length <= maxBatchSize) {
      return readBatch(queries);
    }
    const merged = new Map<string, FormStatusObservation>();
    for (let offset = 0; offset < queries.length; offset += maxBatchSize) {
      const batch = queries.slice(offset, offset + maxBatchSize);
      const result = await readBatch(batch);
      for (const [key, observation] of result) {
        merged.set(key, observation);
      }
    }
    return merged;
  };
}

function parseDraftFenceRevision(revision: number | string): number {
  const numeric = typeof revision === 'number'
    ? revision
    : (/^[0-9]+$/.test(revision) ? Number(revision) : Number.NaN);
  if (!Number.isSafeInteger(numeric) || numeric < 1) {
    throw new Error('Draft fence revision must be a positive integer');
  }
  return numeric;
}

export interface SelectedInstanceRecordWithSubject extends ResolvedInstanceRecord {
  readonly subject?: NonNullable<DraftKey['subject']>;
}

export type HttpAvailableResponseSelection =
  Omit<Extract<ResponseSelectionOutcome, { status: 'available' }>, 'records'> & {
    readonly records: SelectedInstanceRecordWithSubject[];
  };

export type HttpResponseSelectionOutcome =
  HttpAvailableResponseSelection | Extract<ResponseSelectionOutcome, { status: 'unavailable' }>;

export type SealedSelectionListRequest = components['schemas']['SealedSelectionListRequest'];

export interface SealedSelectionListItem {
  readonly responseId: string;
  readonly definitionVersion: string;
  readonly responseHash?: Sha256Digest;
  readonly authored: string;
  readonly kind: 'filing' | 'open-draft';
  readonly subject: NonNullable<DraftKey['subject']>;
  readonly data: unknown;
}

export interface SealedSelectionListPage {
  readonly items: readonly SealedSelectionListItem[];
  readonly nextCursor?: string;
  readonly searchIncomplete: boolean;
}

export type SealedSelectionListOutcome =
  ({ readonly status: 'available' } & SealedSelectionListPage) | { readonly status: 'unavailable' };

export interface SealedSelectionListOptions {
  readonly signal?: AbortSignal;
  readonly scope?: string;
}

export interface HttpResponseSelectorConfig {
  readonly baseUrl: string;
  /** Optional mapping from Surface scope label to 64-hex `x-stack-scope-key`. */
  readonly scopeKeys?: Readonly<Record<string, ScopeKey>>;
  readonly scopeKey?: ScopeKey;
  /** Optional default Surface scope label for catalog selection and list requests. */
  readonly defaultScope?: string;
  /** When set, refuses any selection outside `pinnedScope`. */
  readonly pinnedScope?: string;
  readonly accessToken?:
    | string
    | AccessTokenProvider
    | ((scope?: string) => Promise<string | undefined> | string | undefined);
  readonly fetchImpl?: FetchLike;
}

/**
 * Live `@formspec-org/types` `ResponseSelector` calling `formspec-server`'s `POST /responses/select`
 * for both `catalog` and `definition` selection requests.
 */
export class HttpResponseSelector implements ResponseSelector {
  private readonly baseUrl: string;
  private readonly scopeKeys: Readonly<Record<string, ScopeKey>>;
  private readonly scopeKey?: ScopeKey;
  private readonly defaultScope?: string;
  private readonly pinnedScope?: string;
  private readonly accessToken?: HttpResponseSelectorConfig['accessToken'];
  private readonly fetchImpl: FetchLike;

  constructor(config: HttpResponseSelectorConfig) {
    if (!config.baseUrl.trim()) {
      throw new Error('HttpResponseSelector baseUrl is required');
    }
    this.baseUrl = config.baseUrl.replace(/\/+$/, '');
    this.scopeKeys = config.scopeKeys ?? {};
    this.scopeKey = config.scopeKey === undefined ? undefined : parseScopeKey(config.scopeKey);
    this.defaultScope = config.defaultScope;
    this.pinnedScope = config.pinnedScope;
    this.accessToken = config.accessToken;
    this.fetchImpl = config.fetchImpl ?? defaultFetch();
  }

  forScope(scope: string): HttpResponseSelector {
    if (this.pinnedScope !== undefined && this.pinnedScope !== scope) {
      throw new Error(`HttpResponseSelector is pinned to scope "${this.pinnedScope}"`);
    }
    const explicitKey = this.resolveExplicitScopeKey(scope);
    return new HttpResponseSelector({
      baseUrl: this.baseUrl,
      scopeKeys: explicitKey !== undefined ? { [scope]: explicitKey } : this.scopeKeys,
      scopeKey:
        explicitKey ?? (Object.keys(this.scopeKeys).length === 0 ? this.scopeKey : undefined),
      pinnedScope: scope,
      accessToken: this.accessToken,
      fetchImpl: this.fetchImpl,
    });
  }

  private resolveExplicitScopeKey(scope: string): ScopeKey | undefined {
    if (Object.hasOwn(this.scopeKeys, scope)) {
      const mapped = this.scopeKeys[scope];
      return mapped === undefined ? undefined : parseScopeKey(mapped);
    }
    if (/^[0-9a-f]{64}$/.test(scope)) {
      return parseScopeKey(scope);
    }
    return undefined;
  }

  private scopeKeyFor(scope: string | undefined): ScopeKey | undefined {
    if (this.pinnedScope !== undefined) {
      if (scope !== undefined && scope.length > 0 && scope !== this.pinnedScope) {
        return undefined;
      }
      const explicit = this.resolveExplicitScopeKey(this.pinnedScope);
      if (explicit !== undefined) return explicit;
      return this.scopeKey;
    }
    if (scope !== undefined && scope.length > 0) {
      const explicit = this.resolveExplicitScopeKey(scope);
      if (explicit !== undefined) return explicit;
      if (Object.keys(this.scopeKeys).length > 0) {
        return undefined;
      }
      return this.scopeKey;
    }
    if (this.defaultScope !== undefined && this.defaultScope.length > 0) {
      const fallback = this.resolveExplicitScopeKey(this.defaultScope);
      if (fallback !== undefined) return fallback;
    }
    return this.scopeKey;
  }

  private async tokenFor(scope: string | undefined): Promise<string | undefined> {
    if (typeof this.accessToken === 'function') {
      return this.accessToken(scope);
    }
    return this.accessToken;
  }

  private async postSelection(
    path: '/responses/select' | '/responses/select/list',
    body: object,
    reqScope: string | undefined,
    signal?: AbortSignal,
  ): Promise<unknown> {
    let response: Response | undefined;
    try {
      const resolvedScopeKey = this.scopeKeyFor(reqScope);
      if (
        resolvedScopeKey === undefined &&
        (this.pinnedScope !== undefined || Object.keys(this.scopeKeys).length > 0)
      ) {
        return undefined;
      }
      signal?.throwIfAborted();
      const headers = new Headers({
        accept: 'application/json',
        'content-type': 'application/json',
        ...scopeKeyHeaders(resolvedScopeKey),
      });
      const token = await this.tokenFor(reqScope);
      signal?.throwIfAborted();
      if (token) headers.set('authorization', `Bearer ${token}`);

      response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method: 'POST',
        redirect: 'error',
        headers,
        signal,
        body: JSON.stringify(body),
      });
      if (!response.ok) return undefined;
      const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
      const isJson = path === '/responses/select/list'
        ? /^application\/(?:[a-z0-9.+-]+\+)?json(?:\s*;|$)/.test(contentType)
        : contentType === '' || contentType.includes('json');
      if (!isJson) return undefined;

      signal?.throwIfAborted();
      const rawText = await response.text();
      signal?.throwIfAborted();
      return parseJsonExact(rawText);
    } catch {
      return undefined;
    } finally {
      if (response && !response.bodyUsed) {
        void response.body?.cancel().catch(() => {});
      }
    }
  }

  async select(
    requests: readonly ResponseSelectionRequest[],
    signal?: AbortSignal,
  ): Promise<ReadonlyMap<string, HttpResponseSelectionOutcome>> {
    const out = new Map<string, HttpResponseSelectionOutcome>();

    await Promise.all(
      requests.map(async (req) => {
        if (
          req.kind === 'definition' &&
          this.pinnedScope !== undefined &&
          req.scope !== this.pinnedScope
        ) {
          out.set(req.key, { status: 'unavailable' });
          return;
        }
        const reqScope = req.kind === 'definition' ? req.scope : this.pinnedScope ?? this.defaultScope;
        try {
          const pin = req.pin === undefined ? undefined : canonicalPinDelivery(req.pin);
          const body = req.kind === 'catalog'
            ? {
                key: req.key,
                kind: 'catalog',
                catalogRef: req.catalogRef,
                catalogDigest: req.catalogDigest,
                sourceRef: req.sourceRef,
                routeParams: req.routeParams === undefined ? undefined : { ...req.routeParams },
                consumerSubject: req.consumerSubject === undefined ? undefined : { ...req.consumerSubject },
                pin,
              }
            : {
                key: req.key,
                kind: 'definition',
                scope: req.scope,
                selection: req.selection,
                consumerSubject: req.consumerSubject === undefined ? undefined : { ...req.consumerSubject },
                projection: req.projection === undefined ? undefined : [...req.projection],
                fallback: req.fallback,
                pin,
              };
          const parsed = await this.postSelection('/responses/select', body, reqScope, signal);
          const outcome = parseSelectionOutcome(parsed);
          if (pin !== undefined && outcome.status === 'available' && !matchesRequestedPin(pin, outcome)) {
            out.set(req.key, { status: 'unavailable' });
            return;
          }
          out.set(req.key, outcome);
        } catch {
          out.set(req.key, { status: 'unavailable' });
        }
      }),
    );

    return out;
  }

  async selectList(
    request: SealedSelectionListRequest & { readonly scope?: string },
    signalOrOptions?: AbortSignal | SealedSelectionListOptions,
    scopeOverride?: string,
  ): Promise<SealedSelectionListOutcome> {
    const options = signalOrOptions instanceof AbortSignal ? undefined : signalOrOptions;
    const signal = signalOrOptions instanceof AbortSignal ? signalOrOptions : options?.signal;
    const requestedScope = scopeOverride ?? options?.scope ?? request.scope;
    if (requestedScope !== undefined && this.pinnedScope !== undefined && requestedScope !== this.pinnedScope) {
      return { status: 'unavailable' };
    }
    const reqScope = requestedScope ?? this.pinnedScope ?? this.defaultScope;
    const { catalogRef, catalogDigest, sourceRef, routeParams, consumerSubject, limit, cursor } = request;
    const body = { catalogRef, catalogDigest, sourceRef, routeParams, consumerSubject, limit, cursor };
    const parsed = await this.postSelection('/responses/select/list', body, reqScope, signal);
    return parseSelectionListPage(parsed);
  }
}
