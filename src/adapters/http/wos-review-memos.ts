/**
 * @filedesc Domain-neutral HTTP client for WOS multi-round review memos, isolated
 * single-child-subject reopens/amendments, and sibling-isolated filtered per-subject
 * review exports (`fs-ufdf`, `work-spec/specs/api/review-memos.md`).
 */
import { canonicalJsonBytes } from '@formspec-org/integrity-canonical';
import type { DecidedDisposition } from '@formspec-org/types';
import type { components } from '../../api/generated/wos-public.js';
import { generateIdempotencyKey } from '../../shared/idempotency-key.ts';
import { isRecord } from '../../shared/is-record.ts';
import type { ScopeKey } from '../../shared/scope-key.ts';
import { HttpAdapterError, HttpClient, type AccessTokenProvider, type FetchLike } from './http-client.ts';

export type WosCaseReviewMemoResponse = components['schemas']['CaseReviewMemoResponse'];
export type WosReviewFinding = components['schemas']['ReviewFinding'];
export type WosCreateReviewFindingRequest = components['schemas']['CreateReviewFindingRequest'];
export type WosAppendReviewEntryRequest = components['schemas']['AppendReviewEntryRequest'];
export type WosResolveReviewFindingRequest = components['schemas']['ResolveReviewFindingRequest'];
export type WosCaseSubjectReopensResponse = components['schemas']['CaseSubjectReopensResponse'];
export type WosSubjectReopenRecord = components['schemas']['SubjectReopenRecord'];
export type WosCreateSubjectReopenRequest = components['schemas']['CreateSubjectReopenRequest'];
export type WosRecordSubjectAmendmentRequest = components['schemas']['RecordSubjectAmendmentRequest'];
export type WosFilteredSubjectReviewExportRequest =
  components['schemas']['FilteredSubjectReviewExportRequest'];
export type WosFilteredSubjectReviewExportResponse =
  components['schemas']['FilteredSubjectReviewExportResponse'];

export interface HttpWosReviewMemosClientConfig {
  readonly baseUrl: string;
  readonly scopeKey?: ScopeKey;
  readonly accessToken?: string | AccessTokenProvider;
  readonly fetchImpl?: FetchLike;
}

export interface WosReviewMemoRequestOptions {
  readonly signal?: AbortSignal;
  readonly idempotencyKey?: string;
}

const SHA256_PREFIXED = /^sha256:[0-9a-f]{64}$/;

function toHex(bytes: Uint8Array): string {
  let out = '';
  for (const byte of bytes) {
    out += byte.toString(16).padStart(2, '0');
  }
  return out;
}

function encodeSegment(raw: string, label: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error(`${label} is required`);
  }
  return encodeURIComponent(trimmed);
}

function isFindingShape(value: unknown): value is WosReviewFinding {
  return (
    isRecord(value) &&
    typeof value.findingId === 'string' &&
    typeof value.caseLedgerId === 'string' &&
    typeof value.responseId === 'string' &&
    typeof value.responseHash === 'string' &&
    SHA256_PREFIXED.test(value.responseHash) &&
    typeof value.itemPath === 'string' &&
    (value.status === 'open' ||
      value.status === 'closed' ||
      value.status === 'after-action-recommended') &&
    typeof value.currentRound === 'number' &&
    Array.isArray(value.entries)
  );
}

function isCaseReviewMemoResponse(value: unknown): value is WosCaseReviewMemoResponse {
  return (
    isRecord(value) &&
    typeof value.caseLedgerId === 'string' &&
    typeof value.parentResponseId === 'string' &&
    typeof value.parentResponseHash === 'string' &&
    Array.isArray(value.findings) &&
    value.findings.every(isFindingShape)
  );
}

function isSubjectReopenShape(value: unknown): value is WosSubjectReopenRecord {
  return (
    isRecord(value) &&
    typeof value.reopenId === 'string' &&
    typeof value.caseLedgerId === 'string' &&
    isRecord(value.subject) &&
    typeof value.originalResponseId === 'string' &&
    typeof value.originalResponseHash === 'string' &&
    SHA256_PREFIXED.test(value.originalResponseHash) &&
    (value.status === 'open' || value.status === 'amended' || value.status === 'completed')
  );
}

function isCaseSubjectReopensResponse(value: unknown): value is WosCaseSubjectReopensResponse {
  return (
    isRecord(value) &&
    typeof value.caseLedgerId === 'string' &&
    Array.isArray(value.items) &&
    value.items.every(isSubjectReopenShape)
  );
}

function isFilteredSubjectReviewExportResponse(
  value: unknown,
): value is WosFilteredSubjectReviewExportResponse {
  return (
    isRecord(value) &&
    typeof value.caseLedgerId === 'string' &&
    isRecord(value.subject) &&
    typeof value.exportedAt === 'string' &&
    typeof value.exportDigest === 'string' &&
    SHA256_PREFIXED.test(value.exportDigest) &&
    value.siblingIsolationVerified === true &&
    Array.isArray(value.filings) &&
    Array.isArray(value.dispositions) &&
    Array.isArray(value.findings) &&
    Array.isArray(value.reopens) &&
    Array.isArray(value.canonicalResponses)
  );
}

function assertFindingShape(value: unknown): WosReviewFinding {
  if (!isFindingShape(value)) {
    throw new HttpAdapterError('Malformed ReviewFinding response payload', 502, undefined, value);
  }
  return value;
}

function assertSubjectReopenShape(value: unknown): WosSubjectReopenRecord {
  if (!isSubjectReopenShape(value)) {
    throw new HttpAdapterError(
      'Malformed SubjectReopenRecord response payload',
      502,
      undefined,
      value,
    );
  }
  return value;
}

/**
 * Offline verification of `FilteredSubjectReviewExportResponse.exportDigest` over canonical JSON
 * (preserving exact ADR 0170 numeric tokens parsed by `parseJsonExact`). Fails closed on mismatch.
 */
export async function verifySubjectReviewExportDigest(
  payload: WosFilteredSubjectReviewExportResponse,
): Promise<boolean> {
  if (
    !isRecord(payload) ||
    typeof payload.exportDigest !== 'string' ||
    !SHA256_PREFIXED.test(payload.exportDigest) ||
    payload.siblingIsolationVerified !== true
  ) {
    return false;
  }
  if (!globalThis.crypto?.subtle) {
    return false;
  }
  try {
    const preimage = canonicalJsonBytes({
      caseLedgerId: payload.caseLedgerId,
      subject: payload.subject,
      filings: payload.filings,
      dispositions: payload.dispositions,
      findings: payload.findings,
      reopens: payload.reopens,
      canonicalResponses: payload.canonicalResponses,
    });
    const digest = await globalThis.crypto.subtle.digest('SHA-256', preimage);
    return `sha256:${toHex(new Uint8Array(digest))}` === payload.exportDigest;
  } catch {
    return false;
  }
}

export type WosCanonicalDisposition = DecidedDisposition['review'];

export const WOS_CANONICAL_DISPOSITIONS: readonly WosCanonicalDisposition[] = [
  'returned',
  'accepted',
  'accepted-with-comments',
  'best-and-final',
  'closed-without-acceptance',
  'reopened',
] as const;

export function isWosDispositionLocked(state: string | undefined): boolean {
  return state === 'best-and-final' || state === 'closed-without-acceptance';
}

export interface WosReviewMemosPort {
  listReviewMemos(
    caseId: string,
    options?: Pick<WosReviewMemoRequestOptions, 'signal'>,
  ): Promise<WosCaseReviewMemoResponse>;
  createReviewFinding(
    caseId: string,
    request: WosCreateReviewFindingRequest,
    options?: WosReviewMemoRequestOptions,
  ): Promise<WosReviewFinding>;
  appendReviewEntry(
    caseId: string,
    findingId: string,
    request: WosAppendReviewEntryRequest,
    options?: WosReviewMemoRequestOptions,
  ): Promise<WosReviewFinding>;
  resolveReviewFinding(
    caseId: string,
    findingId: string,
    request: WosResolveReviewFindingRequest,
    options?: WosReviewMemoRequestOptions,
  ): Promise<WosReviewFinding>;
  listSubjectReopens(
    caseId: string,
    options?: Pick<WosReviewMemoRequestOptions, 'signal'>,
  ): Promise<WosCaseSubjectReopensResponse>;
  createSubjectReopen(
    caseId: string,
    request: WosCreateSubjectReopenRequest,
    options?: WosReviewMemoRequestOptions,
  ): Promise<WosSubjectReopenRecord>;
  recordSubjectAmendment(
    caseId: string,
    reopenId: string,
    request: WosRecordSubjectAmendmentRequest,
    options?: WosReviewMemoRequestOptions,
  ): Promise<WosSubjectReopenRecord>;
  exportSubjectReview(
    caseId: string,
    request: WosFilteredSubjectReviewExportRequest,
    options?: Pick<WosReviewMemoRequestOptions, 'signal'>,
  ): Promise<WosFilteredSubjectReviewExportResponse>;
}

/**
 * Domain-neutral HTTP client for WOS review memos, isolated single-subject reopens,
 * and sibling-isolated filtered per-subject review exports.
 */
export class HttpWosReviewMemosClient implements WosReviewMemosPort {
  private readonly client: HttpClient;

  constructor(config: HttpWosReviewMemosClientConfig) {
    this.client = new HttpClient({
      baseUrl: config.baseUrl,
      ...(config.scopeKey !== undefined ? { scopeKey: config.scopeKey } : {}),
      ...(config.accessToken !== undefined ? { accessToken: config.accessToken } : {}),
      ...(config.fetchImpl !== undefined ? { fetchImpl: config.fetchImpl } : {}),
    });
  }

  async listReviewMemos(
    caseId: string,
    options?: Pick<WosReviewMemoRequestOptions, 'signal'>,
  ): Promise<WosCaseReviewMemoResponse> {
    const seg = encodeSegment(caseId, 'caseId');
    const payload = await this.client.getJson<unknown>(`/api/v1/cases/${seg}/review-memos`, {
      ...(options?.signal ? { signal: options.signal } : {}),
      requireJson: true,
      requireNoStore: true,
      successStatuses: [200],
    });
    if (!isCaseReviewMemoResponse(payload)) {
      throw new HttpAdapterError(
        'Malformed CaseReviewMemoResponse payload',
        502,
        undefined,
        payload,
      );
    }
    return payload;
  }

  async createReviewFinding(
    caseId: string,
    request: WosCreateReviewFindingRequest,
    options?: WosReviewMemoRequestOptions,
  ): Promise<WosReviewFinding> {
    const seg = encodeSegment(caseId, 'caseId');
    const payload = await this.client.postJson<unknown>(
      `/api/v1/cases/${seg}/review-memos/findings`,
      request,
      {
        ...(options?.signal ? { signal: options.signal } : {}),
        idempotencyKey: options?.idempotencyKey ?? generateIdempotencyKey(),
        requireJson: true,
        requireNoStore: true,
        successStatuses: [201],
      },
    );
    return assertFindingShape(payload);
  }

  async appendReviewEntry(
    caseId: string,
    findingId: string,
    request: WosAppendReviewEntryRequest,
    options?: WosReviewMemoRequestOptions,
  ): Promise<WosReviewFinding> {
    const caseSeg = encodeSegment(caseId, 'caseId');
    const findingSeg = encodeSegment(findingId, 'findingId');
    const payload = await this.client.postJson<unknown>(
      `/api/v1/cases/${caseSeg}/review-memos/findings/${findingSeg}/entries`,
      request,
      {
        ...(options?.signal ? { signal: options.signal } : {}),
        idempotencyKey: options?.idempotencyKey ?? generateIdempotencyKey(),
        requireJson: true,
        requireNoStore: true,
        successStatuses: [200],
      },
    );
    return assertFindingShape(payload);
  }

  async resolveReviewFinding(
    caseId: string,
    findingId: string,
    request: WosResolveReviewFindingRequest,
    options?: WosReviewMemoRequestOptions,
  ): Promise<WosReviewFinding> {
    const caseSeg = encodeSegment(caseId, 'caseId');
    const findingSeg = encodeSegment(findingId, 'findingId');
    const payload = await this.client.postJson<unknown>(
      `/api/v1/cases/${caseSeg}/review-memos/findings/${findingSeg}/resolve`,
      request,
      {
        ...(options?.signal ? { signal: options.signal } : {}),
        idempotencyKey: options?.idempotencyKey ?? generateIdempotencyKey(),
        requireJson: true,
        requireNoStore: true,
        successStatuses: [200],
      },
    );
    return assertFindingShape(payload);
  }

  async listSubjectReopens(
    caseId: string,
    options?: Pick<WosReviewMemoRequestOptions, 'signal'>,
  ): Promise<WosCaseSubjectReopensResponse> {
    const seg = encodeSegment(caseId, 'caseId');
    const payload = await this.client.getJson<unknown>(`/api/v1/cases/${seg}/subject-reopens`, {
      ...(options?.signal ? { signal: options.signal } : {}),
      requireJson: true,
      requireNoStore: true,
      successStatuses: [200],
    });
    if (!isCaseSubjectReopensResponse(payload)) {
      throw new HttpAdapterError(
        'Malformed CaseSubjectReopensResponse payload',
        502,
        undefined,
        payload,
      );
    }
    return payload;
  }

  async createSubjectReopen(
    caseId: string,
    request: WosCreateSubjectReopenRequest,
    options?: WosReviewMemoRequestOptions,
  ): Promise<WosSubjectReopenRecord> {
    const seg = encodeSegment(caseId, 'caseId');
    const payload = await this.client.postJson<unknown>(
      `/api/v1/cases/${seg}/subject-reopens`,
      request,
      {
        ...(options?.signal ? { signal: options.signal } : {}),
        idempotencyKey: options?.idempotencyKey ?? generateIdempotencyKey(),
        requireJson: true,
        requireNoStore: true,
        successStatuses: [201],
      },
    );
    return assertSubjectReopenShape(payload);
  }

  async recordSubjectAmendment(
    caseId: string,
    reopenId: string,
    request: WosRecordSubjectAmendmentRequest,
    options?: WosReviewMemoRequestOptions,
  ): Promise<WosSubjectReopenRecord> {
    const caseSeg = encodeSegment(caseId, 'caseId');
    const reopenSeg = encodeSegment(reopenId, 'reopenId');
    const payload = await this.client.postJson<unknown>(
      `/api/v1/cases/${caseSeg}/subject-reopens/${reopenSeg}/amendment`,
      request,
      {
        ...(options?.signal ? { signal: options.signal } : {}),
        idempotencyKey: options?.idempotencyKey ?? generateIdempotencyKey(),
        requireJson: true,
        requireNoStore: true,
        successStatuses: [200],
      },
    );
    return assertSubjectReopenShape(payload);
  }

  async exportSubjectReview(
    caseId: string,
    request: WosFilteredSubjectReviewExportRequest,
    options?: Pick<WosReviewMemoRequestOptions, 'signal'>,
  ): Promise<WosFilteredSubjectReviewExportResponse> {
    const seg = encodeSegment(caseId, 'caseId');
    const payload = await this.client.postJson<unknown>(
      `/api/v1/cases/${seg}/review-export`,
      request,
      {
        ...(options?.signal ? { signal: options.signal } : {}),
        requireJson: true,
        requireNoStore: true,
        successStatuses: [200],
      },
    );
    if (!isFilteredSubjectReviewExportResponse(payload)) {
      throw new HttpAdapterError(
        'Malformed FilteredSubjectReviewExportResponse payload',
        502,
        undefined,
        payload,
      );
    }
    const verified = await verifySubjectReviewExportDigest(payload);
    if (!verified) {
      throw new HttpAdapterError(
        'Filtered subject review export failed offline canonical digest verification',
        409,
        undefined,
        payload,
      );
    }
    return payload;
  }
}

export interface MemoryWosReviewMemoCaseSeed {
  readonly caseId: string;
  readonly caseLedgerId: string;
  readonly parentResponseId: string;
  readonly parentResponseHash: string;
  readonly parentDisposition?: WosCanonicalDisposition;
  readonly findings?: readonly WosReviewFinding[];
  readonly reopens?: readonly WosSubjectReopenRecord[];
  readonly subjectFilings?: Readonly<
    Record<
      string,
      {
        readonly filings: WosFilteredSubjectReviewExportResponse['filings'];
        readonly dispositions: WosFilteredSubjectReviewExportResponse['dispositions'];
        readonly canonicalResponses?: WosFilteredSubjectReviewExportResponse['canonicalResponses'];
      }
    >
  >;
}

export interface MemoryWosReviewMemosClient extends WosReviewMemosPort {
  setCaseDisposition(caseId: string, disposition: WosCanonicalDisposition): void;
  getCaseDisposition(caseId: string): WosCanonicalDisposition | undefined;
}

async function computeSubjectReviewExportDigest(
  payload: Pick<
    WosFilteredSubjectReviewExportResponse,
    'caseLedgerId' | 'subject' | 'filings' | 'dispositions' | 'findings' | 'reopens' | 'canonicalResponses'
  >,
): Promise<string> {
  const preimage = canonicalJsonBytes({
    caseLedgerId: payload.caseLedgerId,
    subject: payload.subject,
    filings: payload.filings,
    dispositions: payload.dispositions,
    findings: payload.findings,
    reopens: payload.reopens,
    canonicalResponses: payload.canonicalResponses,
  });
  const digest = await globalThis.crypto.subtle.digest('SHA-256', preimage);
  return `sha256:${toHex(new Uint8Array(digest))}`;
}

/**
 * Deterministic in-memory `WosReviewMemosPort` mirroring WOS `review-memos` invariants
 * (max-round enforcement, locked-disposition refusal, isolated single-subject reopen,
 * and canonical SHA-256 `exportDigest` verification) for local preview and test suites.
 */
export function createMemoryWosReviewMemosClient(
  seeds: readonly MemoryWosReviewMemoCaseSeed[],
  options?: {
    readonly actorRef?: string;
    readonly now?: () => string;
  },
): MemoryWosReviewMemosClient {
  const actorRef = options?.actorRef ?? 'actor:human:preview-reviewer';
  const now = options?.now ?? (() => new Date().toISOString());

  interface MutableCaseState {
    caseLedgerId: string;
    parentResponseId: string;
    parentResponseHash: string;
    parentDisposition?: WosCanonicalDisposition;
    findings: WosReviewFinding[];
    reopens: WosSubjectReopenRecord[];
    subjectFilings: Record<
      string,
      {
        filings: WosFilteredSubjectReviewExportResponse['filings'];
        dispositions: WosFilteredSubjectReviewExportResponse['dispositions'];
        canonicalResponses: WosFilteredSubjectReviewExportResponse['canonicalResponses'];
      }
    >;
  }

  const cases = new Map<string, MutableCaseState>();
  for (const seed of seeds) {
    const subjectFilings: MutableCaseState['subjectFilings'] = {};
    for (const [subjectId, entry] of Object.entries(seed.subjectFilings ?? {})) {
      subjectFilings[subjectId] = {
        filings: structuredClone(entry.filings),
        dispositions: structuredClone(entry.dispositions),
        canonicalResponses: structuredClone(entry.canonicalResponses ?? []),
      };
    }
    cases.set(seed.caseId, {
      caseLedgerId: seed.caseLedgerId,
      parentResponseId: seed.parentResponseId,
      parentResponseHash: seed.parentResponseHash,
      ...(seed.parentDisposition ? { parentDisposition: seed.parentDisposition } : {}),
      findings: structuredClone([...(seed.findings ?? [])]),
      reopens: structuredClone([...(seed.reopens ?? [])]),
      subjectFilings,
    });
  }

  let seq = 1;
  const requireCase = (caseId: string): MutableCaseState => {
    const found = cases.get(caseId);
    if (!found) {
      throw new Error(`Review memo case "${caseId}" not found`);
    }
    return found;
  };
  const assertUnlocked = (state: MutableCaseState, action: string): void => {
    if (isWosDispositionLocked(state.parentDisposition)) {
      throw new Error(
        `Cannot ${action}: case is locked in "${state.parentDisposition}" disposition`,
      );
    }
  };

  return {
    setCaseDisposition(caseId, disposition) {
      requireCase(caseId).parentDisposition = disposition;
    },
    getCaseDisposition(caseId) {
      return cases.get(caseId)?.parentDisposition;
    },
    async listReviewMemos(caseId) {
      const state = requireCase(caseId);
      return {
        caseLedgerId: state.caseLedgerId,
        parentResponseId: state.parentResponseId,
        parentResponseHash: state.parentResponseHash,
        findings: structuredClone(state.findings),
      };
    },
    async createReviewFinding(caseId, request) {
      const state = requireCase(caseId);
      assertUnlocked(state, 'create review finding');
      const timestamp = now();
      const findingId = `finding-${seq++}`;
      const finding: WosReviewFinding = {
        findingId,
        caseLedgerId: state.caseLedgerId,
        responseId: request.responseId,
        responseHash: request.responseHash,
        itemPath: request.itemPath,
        ...(request.itemLabel ? { itemLabel: request.itemLabel } : {}),
        ...(request.subject ? { subject: structuredClone(request.subject) } : {}),
        status: 'open',
        currentRound: 1,
        maxRounds: request.maxRounds ?? 3,
        createdAt: timestamp,
        createdBy: actorRef,
        updatedAt: timestamp,
        entries: [
          {
            entryId: `entry-${seq++}`,
            round: 1,
            entryKind: 'action-required',
            body: request.body,
            authorRef: actorRef,
            recordedAt: timestamp,
          },
        ],
      };
      state.findings.push(finding);
      return structuredClone(finding);
    },
    async appendReviewEntry(caseId, findingId, request) {
      const state = requireCase(caseId);
      assertUnlocked(state, 'append review entry');
      const finding = state.findings.find((f) => f.findingId === findingId);
      if (!finding) throw new Error(`Finding "${findingId}" not found`);
      if (finding.status !== 'open') {
        throw new Error(`Finding "${findingId}" is "${finding.status}" and cannot accept new entries`);
      }
      const maxRounds = finding.maxRounds ?? 3;
      const advancesRound =
        request.entryKind === 'action-required' || request.entryKind === 'reviewer-follow-up';
      const nextRound = advancesRound ? finding.currentRound + 1 : finding.currentRound;
      if (nextRound > maxRounds) {
        throw new Error(`Finding "${findingId}" reached maximum review round limit (${maxRounds})`);
      }
      const timestamp = now();
      finding.currentRound = nextRound;
      finding.updatedAt = timestamp;
      finding.entries.push({
        entryId: `entry-${seq++}`,
        round: nextRound,
        entryKind: request.entryKind,
        body: request.body,
        authorRef: actorRef,
        recordedAt: timestamp,
        ...(request.amendedResponseId ? { amendedResponseId: request.amendedResponseId } : {}),
        ...(request.amendedResponseHash ? { amendedResponseHash: request.amendedResponseHash } : {}),
      });
      return structuredClone(finding);
    },
    async resolveReviewFinding(caseId, findingId, request) {
      const state = requireCase(caseId);
      assertUnlocked(state, 'resolve review finding');
      const finding = state.findings.find((f) => f.findingId === findingId);
      if (!finding) throw new Error(`Finding "${findingId}" not found`);
      const timestamp = now();
      finding.status = request.status;
      finding.updatedAt = timestamp;
      finding.entries.push({
        entryId: `entry-${seq++}`,
        round: finding.currentRound,
        entryKind: 'resolution',
        body: request.body,
        authorRef: actorRef,
        recordedAt: timestamp,
      });
      return structuredClone(finding);
    },
    async listSubjectReopens(caseId) {
      const state = requireCase(caseId);
      return {
        caseLedgerId: state.caseLedgerId,
        items: structuredClone(state.reopens),
      };
    },
    async createSubjectReopen(caseId, request) {
      const state = requireCase(caseId);
      assertUnlocked(state, 'reopen subject');
      const timestamp = now();
      const record: WosSubjectReopenRecord = {
        reopenId: `reopen-${seq++}`,
        caseLedgerId: state.caseLedgerId,
        subject: structuredClone(request.subject),
        originalResponseId: request.responseId,
        originalResponseHash: request.responseHash,
        reason: request.reason,
        status: 'open',
        reopenedAt: timestamp,
        reopenedBy: actorRef,
        ...(request.outcomeUri ? { outcomeUri: request.outcomeUri } : {}),
      };
      state.reopens.push(record);
      const bucket = state.subjectFilings[request.subject.id];
      if (bucket) {
        bucket.dispositions = bucket.dispositions.map((disp) =>
          disp.responseId === request.responseId
            ? {
                ...disp,
                state: 'reopened',
                decidedAt: timestamp,
                comments: [
                  ...disp.comments,
                  { id: `c-reopen-${seq++}`, body: request.reason, recordedAt: timestamp },
                ],
              }
            : disp,
        );
      }
      return structuredClone(record);
    },
    async recordSubjectAmendment(caseId, reopenId, request) {
      const state = requireCase(caseId);
      assertUnlocked(state, 'record subject amendment');
      const reopen = state.reopens.find((r) => r.reopenId === reopenId);
      if (!reopen) throw new Error(`Reopen "${reopenId}" not found`);
      const timestamp = now();
      reopen.status = 'amended';
      reopen.amendedAt = timestamp;
      reopen.amendedBy = actorRef;
      reopen.amendedResponseId = request.amendedResponseId;
      reopen.amendedResponseHash = request.amendedResponseHash;
      return structuredClone(reopen);
    },
    async exportSubjectReview(caseId, request) {
      const state = requireCase(caseId);
      const subjectId = request.subject.id;
      const bucket = state.subjectFilings[subjectId];
      const filings = structuredClone(bucket?.filings ?? []);
      const dispositions =
        request.includeDispositions === false ? [] : structuredClone(bucket?.dispositions ?? []);
      const findings =
        request.includeFindings === false
          ? []
          : structuredClone(state.findings.filter((f) => f.subject?.id === subjectId));
      const reopens =
        request.includeReopens === false
          ? []
          : structuredClone(state.reopens.filter((r) => r.subject.id === subjectId));
      const canonicalResponses =
        request.includeCanonicalResponse === true
          ? structuredClone(bucket?.canonicalResponses ?? [])
          : [];

      const exportDigest = await computeSubjectReviewExportDigest({
        caseLedgerId: state.caseLedgerId,
        subject: request.subject,
        filings,
        dispositions,
        findings,
        reopens,
        canonicalResponses,
      });

      const payload: WosFilteredSubjectReviewExportResponse = {
        caseLedgerId: state.caseLedgerId,
        subject: structuredClone(request.subject),
        exportedAt: now(),
        exportDigest,
        siblingIsolationVerified: true,
        filings,
        dispositions,
        findings,
        reopens,
        canonicalResponses,
      };
      const verified = await verifySubjectReviewExportDigest(payload);
      if (!verified) {
        throw new Error(
          'Preview subject review export failed offline canonical digest verification',
        );
      }
      return payload;
    },
  };
}
