/**
 * @filedesc Domain-neutral HTTP client for WOS multi-round review memos, isolated
 * single-child-subject reopens/amendments, and sibling-isolated filtered per-subject
 * review exports (`fs-ufdf`, `work-spec/specs/api/review-memos.md`).
 */
import { canonicalJsonBytes } from '@formspec-org/integrity-canonical';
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

/**
 * Domain-neutral HTTP client for WOS review memos, isolated single-subject reopens,
 * and sibling-isolated filtered per-subject review exports.
 */
export class HttpWosReviewMemosClient {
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
